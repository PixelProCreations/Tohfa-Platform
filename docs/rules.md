# TOHFA Business Rules

> Ground truth. Every rule below is enforced SERVER-SIDE. A hidden button is not a permission.
> Each rule has an ID. Every test that covers a rule must name it, e.g. `it('BR-07: rejects listing priced above fair price ceiling')`.

Sources: Requirements v1.0 (Chapters 2, 5, 6, and the FR-* lists) and Role & Feature Matrix v1.0 (sections §1-§15 and the 11 numbered principles). Authorization values live in `./rbac.json`; this file states behaviour, not grants. Where the two documents disagree, the conflict is recorded at the bottom of this file and the default the codebase implements is named there — do not resolve it in code.

## Legend

| Field | Meaning |
|---|---|
| **Source** | The clause this rule comes from. `§2.x` = Requirements v1.0 Chapter 2 (client-locked). `FR-*` = functional requirement. `Matrix P*` = numbered principle in the Role & Feature Matrix. |
| **Status** | `LOCKED` — client-signed, implement exactly as written. `DERIVED` — follows from a matrix principle or an FR, not separately signed off. `CONTESTED` — the two documents disagree; the rule states the implemented default and appears in *Open contradictions*. |
| **Layer** | Where enforcement lives. Always server-side; the entry names the code path (endpoint, service, job, DB constraint). Client-side checks are UX only and are never the test target. |
| **Scope** | `Track 1` — enforced and tested in the first delivery (backend + admin console). `Deferred` — out of scope for Track 1; the reason is in *Rules NOT enforced in Track 1*. |
| **Test contract** | The minimum assertions. Each sub-test has its own ID (`BR-01a`). A rule is "covered" only when every sub-test exists and passes. |

---

### BR-01 — Expired certificate blocks market listings
| | |
|---|---|
| **Source** | Requirements v1.0 §2.1 |
| **Status** | LOCKED |
| **Layer** | Server-side, enforced in the listing-create path and a nightly job |
| **Scope** | Track 1 |

**Rule.** A farmer who holds no unexpired certificate MUST NOT be able to create a produce listing. Eligibility is decided for the farmer, not per certificate: holding ANY one qualifying certificate (verified, unexpired, PGS or NPOP — see BR-02) permits listing, and other certificates of the same farmer that have expired never block. A certificate is unexpired up to and including its `expires_on` date, judged against today's Asia/Kolkata calendar date. When no certificate qualifies, none is unexpired and awaiting verification (that case is `CERT_UNVERIFIED`, BR-02), and at least one has expired, `POST /listings` returns 422 `CERT_EXPIRED`.

**Implementation notes (2026-10-05).** One query, `listingsRepo.getListingCertEligibility`, answers BR-01 and BR-02 together in the listing-create path. The per-certificate `blocksListings` field on a `Certification` response means only "this certificate does not qualify on its own"; it is not the farmer's eligibility. The rule text used to say "whose certifications are all expired", which disagreed with BR-02; see *Open contradictions* #14.

**Failure mode if unenforced.** Uncertified produce reaches customers under an organic badge — the single largest reputational and legal risk in the platform.

**Test contract.** (`apps/api/src/modules/listings/listings.test.ts`, unit and PostgreSQL-backed, unless noted)
- `BR-01a` A farmer whose only certificate expired yesterday → `POST /listings` returns 422, `code: CERT_EXPIRED`. Tests: `BR-01a: a farmer whose only certificate expired yesterday → 422 CERT_EXPIRED, naming that certificate`; `BR-01a: a farmer whose only certificate (verified) expired yesterday → 422 CERT_EXPIRED`.
- `BR-01b` Re-verifying the certificate clears `farmers.is_market_blocked` within one job cycle (`certifications.test.ts`).
- `BR-01c` A farmer holding a verified, unexpired certificate AND an expired one → the listing is created, and only the qualifying certificate is frozen onto it as a badge. Tests: `BR-01c: a farmer holding a verified, unexpired certificate can list even though another of their certificates has expired`; `BR-01c: a verified, unexpired PGS certificate permits listing although the farmer's NPOP certificate expired yesterday`.
- `BR-01d` A verified certificate expiring today (Asia/Kolkata) still qualifies; one that expired yesterday does not. Tests: `BR-01d: a verified certificate expiring TODAY (Asia/Kolkata) still qualifies; one that expired yesterday does not`; `BR-01d: "expired" is judged against today's Asia/Kolkata calendar date, passed to the eligibility query`; `BR-01d: passes the caller's Asia/Kolkata date as the "today" bound and maps the aggregate row`.

---

### BR-02 — Unverified certificate blocks market listings; verification is manual
| | |
|---|---|
| **Source** | Requirements v1.0 §2.1; Matrix §9, Matrix P7 |
| **Status** | LOCKED |
| **Layer** | Server-side, listing-create path; verification state changed only by an admin action (`certification.mark_verified`) |
| **Scope** | Track 1 |

**Rule.** A certification record is `unverified` until a SUPER_ADMIN or TOHFA_ADMIN marks it verified after checking the issuing body's portal by hand. While a farmer has no *qualifying* certificate (one that is verified, unexpired as defined in BR-01, and of type PGS or NPOP), listing creation MUST be refused. A certificate of type `OTHER` (any other organic scheme, named in `issuingBody`) may be recorded, viewed and verified by an admin, but it NEVER qualifies: it does not clear `farmers.is_market_blocked` (`certificationsRepo.recomputeFarmerMarketBlock` counts only verified, unexpired PGS/NPOP certificates), and its per-certificate `blocksListings` is always true. Holding ANY one qualifying certificate permits listing: other certificates of the same farmer that are expired, `UNVERIFIED` (for example a pending renewal) or `REJECTED` never block. When no certificate qualifies and at least one unexpired PGS or NPOP certificate is awaiting verification, `POST /listings` returns 422 `CERT_UNVERIFIED`, because verification is the way back; otherwise an expired PGS or NPOP certificate gives `CERT_EXPIRED` (BR-01); otherwise (no PGS or NPOP certificate at all — none, or only `OTHER` ones — or only unexpired `REJECTED` ones) it returns 422 `CERT_MISSING`, because adding a certificate is the way back. An `OTHER` certificate is never named as the way back, whatever its status or expiry: verifying or renewing it would not let the farmer list. The listing-create gate refuses every one of these cases itself, from the certificates; it does not depend on the materialised `farmers.is_market_blocked` flag, which is still checked after it. There is no automatic or API-based verification path.

**Implementation notes (2026-10-05).** `CERT_MISSING` closes the gap recorded in *Open contradictions* #14. Only `POST /listings` applies this gate; `PATCH /listings/{id}` and admin approval do not check certificates (not decided, see #14).

**Failure mode if unenforced.** Self-declared organic status. A farmer uploads any PDF and sells under the TOHFA organic badge with no human check.

**Test contract.** (`apps/api/src/modules/listings/listings.test.ts`, unit and PostgreSQL-backed, unless noted)
- `BR-02a` A farmer whose only certificate is unexpired but `unverified` → `POST /listings` returns 422, `code: CERT_UNVERIFIED`. Tests: `BR-02a: a farmer whose only certificate is unexpired but unverified → 422 CERT_UNVERIFIED`; `BR-02a: a farmer whose only certificate is unexpired but UNVERIFIED → 422 CERT_UNVERIFIED`.
- `BR-02b` No endpoint or job can transition `certifications.verification_status` to `verified` without an acting admin user id recorded in `verified_by`.
- `BR-02c` A farmer holding a verified, unexpired certificate plus a pending (`UNVERIFIED`) renewal → the listing is created. Tests: `BR-02c: a pending renewal does not block a farmer who already holds a verified, unexpired certificate`; `BR-02c: an UNVERIFIED renewal does not block a farmer who holds a verified, unexpired NPOP certificate`.
- `BR-02d` An expired certificate plus an unverified, unexpired one, none qualifying → 422 `CERT_UNVERIFIED`. Tests: `BR-02d: an expired certificate plus an unverified unexpired one, none qualifying → 422 CERT_UNVERIFIED (verification is the way back)`; `BR-02d: an expired verified certificate plus an unverified unexpired one, none qualifying → 422 CERT_UNVERIFIED`.
- `BR-02e` A verified, unexpired PGS certificate and a verified, unexpired NPOP certificate each qualify on their own. Test: `BR-02e: a verified, unexpired PGS certificate and a verified, unexpired NPOP certificate each qualify on their own`.
- `BR-02f` A farmer with no certificate at all → `POST /listings` returns 422, `code: CERT_MISSING`, with a detail naming PGS or NPOP, whether `farmers.is_market_blocked` is true or (stale) false. Tests: `BR-02f: a farmer with no qualifying, pending or expired certificate → 422 CERT_MISSING even when is_market_blocked is a stale false`; `BR-02f: with no qualifying certificate the certificate gate answers before the market block (flag set → still 422 CERT_MISSING)`; `BR-02f: a farmer with no certificate at all → 422 CERT_MISSING, naming PGS or NPOP`; `BR-02f: a farmer with no certificate and a stale is_market_blocked = false → still 422 CERT_MISSING (the gate does not depend on the flag)`.
- `BR-02g` Only `REJECTED` certificates: unexpired → 422 `CERT_MISSING` (also with a stale `is_market_blocked = false`); an expired one, or a rejected one next to an expired one → 422 `CERT_EXPIRED`; a rejected one next to an unverified, unexpired one → 422 `CERT_UNVERIFIED`. Tests: `BR-02g: only REJECTED certificates → 422 CERT_MISSING if unexpired (also with a stale is_market_blocked = false), CERT_EXPIRED naming the certificate if expired`; `BR-02g: a REJECTED unexpired certificate next to an UNVERIFIED unexpired one → 422 CERT_UNVERIFIED (verification is still the way back)`.
- `BR-02h` A certificate of type `OTHER` is accepted on create and persisted (`certification_type` gained `OTHER` in `db/migrations/0029_certification_type_other.sql`), may be verified, and never qualifies: `blocksListings` stays true when it is verified and unexpired, and the market block stays set until a verified, unexpired PGS or NPOP certificate exists (`certifications.test.ts`, unit and PostgreSQL-backed). Tests: `BR-02h: the request schema accepts certType OTHER (as well as PGS and NPOP)`; `BR-02h: an OTHER certificate is created and returned with certType OTHER and blocksListings true`; `BR-02h: blocksListings is true for a VERIFIED, unexpired OTHER certificate — OTHER does not qualify on its own`; `BR-02h: blocksListings is false for a VERIFIED, unexpired PGS certificate and for an NPOP one (control)`; `BR-02h: an OTHER certificate is persisted (certification_type accepts OTHER), can be verified, and never lifts the market block; a verified PGS one does`.
- `BR-02i` `OTHER` certificates never name the way back on `POST /listings`: the eligibility query considers only the qualifying types, passed from `LISTING_QUALIFYING_CERT_TYPES` (`certifications.schema.ts`) as a bound parameter, never a second literal list. A farmer whose only certificates are `OTHER` — unexpired and `UNVERIFIED`, expired (verified or not), or verified and unexpired — gets 422 `CERT_MISSING`, never `CERT_UNVERIFIED` or `CERT_EXPIRED`; an `OTHER` certificate of any state next to a verified, unexpired PGS one changes nothing (the listing is created with the PGS badge only); a newer `UNVERIFIED` `OTHER` next to an older `UNVERIFIED` PGS gives `CERT_UNVERIFIED` naming the PGS certificate; an `UNVERIFIED` `OTHER` next to an expired PGS, or a more recently expired `OTHER` next to an older expired NPOP, gives `CERT_EXPIRED` naming the PGS / NPOP certificate. Tests: `BR-02i: the service passes only the qualifying certificate types (LISTING_QUALIFYING_CERT_TYPES: PGS, NPOP — never OTHER) to the eligibility query`; `BR-02i: the qualifying certificate types are a bound parameter, not a second hard-coded list in the SQL`; `BR-02i: a farmer whose only certificate is OTHER, unexpired and UNVERIFIED → 422 CERT_MISSING, never CERT_UNVERIFIED`; `BR-02i: a farmer whose only certificates are OTHER and expired (verified or not) → 422 CERT_MISSING, never CERT_EXPIRED`; `BR-02i: a VERIFIED, unexpired OTHER certificate alone → 422 CERT_MISSING (also with a stale is_market_blocked = false)`; `BR-02i: an OTHER certificate (any state) next to a verified, unexpired PGS one → the listing is created with the PGS badge only`; `BR-02i: a newer UNVERIFIED OTHER next to an older UNVERIFIED PGS → 422 CERT_UNVERIFIED naming the PGS certificate`; `BR-02i: an UNVERIFIED OTHER next to an expired PGS → 422 CERT_EXPIRED naming the PGS certificate (the OTHER is not "the way back")`; `BR-02i: a more recently expired OTHER next to an older expired NPOP → 422 CERT_EXPIRED naming the NPOP certificate`. Farmer mobile mirror (`dashboard.test.ts`): the certification card / banner summary ignores `OTHER` certificates, so an `OTHER`-only farmer sees "No certificate added" (`CERT_MISSING`). Tests: names starting `BR-02i:` in `apps/mobile/src/roles/farmer/tests/dashboard.test.ts`.
- The materialised market block is still checked after the certificate gate: an eligible farmer whose `is_market_blocked` is set → 422 `CERT_EXPIRED`. Test: `keeps the materialised is_market_blocked check after the certificate gate: an eligible farmer whose flag is set → 422 CERT_EXPIRED`.
- `BR-02j` The materialised `farmers.market_block_reason` names the cause the listing gate gives, in the gate's order (`certificationsRepo.recomputeFarmerMarketBlock`, texts in `MARKET_BLOCK_REASON`, `certifications.repo.ts`): an unexpired PGS/NPOP certificate awaiting verification → "pending manual admin verification" (`CERT_UNVERIFIED`), even next to an expired verified one; otherwise an expired PGS/NPOP certificate of any status → "has expired" (`CERT_EXPIRED`), even next to a rejected or `OTHER` one; otherwise no certificate → "No organic certifications uploaded", only `OTHER` → "Only OTHER certifications on record", only unexpired `REJECTED` PGS/NPOP → "were rejected in admin verification" (all `CERT_MISSING`). It used to say "pending" for a rejected-only farmer and for one whose only PGS/NPOP certificate was unverified and expired, and "All organic certifications have expired" for an expired verified certificate next to a pending one. The text is free text for admins; the farmer app does not show or branch on it. Test (`certifications.test.ts`, PostgreSQL-backed): `BR-02j (PostgreSQL): farmers.market_block_reason names the cause the listing gate gives — pending verification, expired, rejected, OTHER-only or none — whatever else the farmer holds`.
- Farmer mobile mirror, display only (`apps/mobile/src/roles/farmer/tests/dashboard.test.ts`, `listings.test.ts`): no certificate → "No certificate added" banner, only rejected ones → "Certificate rejected" banner, a server `CERT_MISSING` → its own localized message.

---

### BR-03 — Four audits per year, one per quarter
| | |
|---|---|
| **Source** | Requirements v1.0 §2.1 |
| **Status** | LOCKED |
| **Layer** | Server-side, audits service + partial unique index `uq_audits_farmer_fy_quarter (farmer_id, fiscal_year, quarter) WHERE status <> 'CANCELLED'` (`db/migrations/0027_audits.sql`) |
| **Scope** | Track 1 (Audit module, contract added 2026-10-01) |

**Rule.** Each farmer has exactly four audits per fiscal year, one per quarter, mixing internal and external types. Scheduling a fifth audit in a quarter MUST be refused.

**Implementation notes (product decision 2026-10-01).** The fiscal year is April-March, labelled `2026-27` (same format as the invoices module); Q1 = Apr-Jun ... Q4 = Jan-Mar. `fiscal_year` and `quarter` are derived server-side from `scheduled_for` in Asia/Kolkata, never sent by the client. A CANCELLED audit does not hold its quarter (the unique index is partial), so a replacement can be scheduled. Compliance (BR-03b) counts COMPLETED audits only: `COMPLIANT` at 4, `PENDING` below 4 while the fiscal year is open, `NON_COMPLIANT` below 4 once it has closed. The "4" is the number of fiscal quarters, not a tunable threshold.

**Failure mode if unenforced.** Compliance cadence collapses; certification tier scores are computed from an inconsistent number of inspections and are not comparable between farmers.

**Test contract.**
- `BR-03a` Second audit scheduled for the same `(farmer, fiscal_year, quarter)` → 409, `code: AUDIT_QUARTER_TAKEN`.
- `BR-03b` A farmer with fewer than 4 completed audits at year end is reported as non-compliant, not silently passed.

---

### BR-04 — Audit rating scale and compliance tiers
| | |
|---|---|
| **Source** | Requirements v1.0 §2.1; Matrix §9 |
| **Status** | LOCKED (resolved for Farm Rating — see below; originally CONTESTED) |
| **Layer** | Server-side, farm-ratings service (`recordAuditRating`) and audits service; thresholds read from `rating_tier_config`, never hard-coded |
| **Scope** | Track 1 |

**Rule (original contradiction, kept as history).** Audit rating is stated as max 100 points, while the tier bands are stated as `<650 Poor`, `650-700 Moderate`, `700-749 Good`, `750+ Excellent`. These cannot both be true. Track 1 originally seeded the tier thresholds as configuration (editable by SUPER_ADMIN only) and implemented no scoring logic, pending client confirmation.

**Resolution (Farm Rating, 2026-09-17).** The client has confirmed the tier scale for Farm Rating (BR-06's 0-100 direct-sum total_score) specifically: `POOR` < 50, `MODERATE` 50-69, `GOOD` 70-84, `EXCELLENT` >= 85. `rating_tier_config` is Track 1's one live consumer of this rule (see its table comment in `db/migrations/0003_farmers_and_farms.sql`), so this resolves BR-04 for the codebase's only implemented rating/tier concept. The original 2025-01-01 placeholder rows (`<650/650-700/700-749/750+`) are kept in `rating_tier_config` as history per root CLAUDE.md §2.3's append-only philosophy; the new rows carry a later `effective_from` and are the generation `resolveTierForScore` actually picks. If a separate, non-Farm-Rating "audit" scoring feature is ever built, its scale still needs its own client confirmation — this resolution only covers Farm Rating.

**Extension to audits (product decision, 2026-10-01).** The product owner confirmed that audits use the same scale: 10 categories x 0-10 = 0-100 on the same seeded `rating_categories`, with the tier read from the same `rating_tier_config` generation at read time (never stored on `audits`). BR-04a/BR-04b therefore apply unchanged to `GET /admin/audits*` and `GET /farmers/me/audits*`. Screens showing `/1000` or `/60` are wrong and are being rewritten.

**Audits feed the farm rating (product decision, 2026-10-01).** The audit and the farm rating are no longer independent: completing an INTERNAL audit creates the farm rating (BR-06), with its tier resolved through the same `resolveTierForScore` lookup at the moment the rating is created and stored on `farm_ratings.tier_code`, as every rating's tier always has been. BR-04a/BR-04b therefore hold for audit-derived ratings too. The audit row itself still stores no tier.

**Failure mode if unenforced.** Every farmer scores under 100 and therefore lands in `Poor` forever, or the scale is silently changed to 1000 and the client's signed thresholds no longer mean what they signed.

**Test contract.**
- `BR-04a` Tier thresholds are read from `rating_tier_config`, not literals — changing config changes the tier a given score maps to.
- `BR-04b` A specific tier IS now asserted for a specific score: 0-49 -> `POOR`, 50-69 -> `MODERATE`, 70-84 -> `GOOD`, 85-100 -> `EXCELLENT` — for audits and for audit-derived farm ratings. (The manual scoring endpoint `PUT /admin/farmers/{id}/rating` that this bullet used to reference was removed on 2026-10-01; a manual edit was reinstated as a permission only on 2026-11-09, see BR-06.)

---

### BR-05 — Major violation count red-flag threshold
| | |
|---|---|
| **Source** | Requirements v1.0 §2.1 |
| **Status** | CONTESTED |
| **Layer** | Server-side, audit-completion path (`major_violations_count`) and the explicit `POST /admin/audits/{id}/red-flag` / `clear-red-flag` actions (`audit.red_flag.manage`) |
| **Scope** | Track 1 for storage and the manual flag; any derivation rule stays deferred |

**Rule.** The document states "major violation count = 0 is a red-flag threshold", which reads backwards — zero major violations is the good state. The intended rule is almost certainly "any major violation (count > 0) red-flags the farm". Track 1 stores `major_violations_count` and `red_flagged` but sets neither automatically. The one automatic effect of completing an audit is the farm rating (BR-06, INTERNAL audits only); neither the MAJOR count nor the red flag changes the rating, and red-flagging or clearing never touches it.

**Failure mode if unenforced.** Implemented literally, every compliant farm is red-flagged and every violating farm passes — an exactly inverted compliance signal.

**Test contract.**
- `BR-05a` `audits.major_violations_count` is persisted and non-nullable on completion.
- `BR-05b` `red_flagged` is only ever set by an explicit admin action in Track 1; no derivation rule is implemented.

---

### BR-06 — Farm rating is 10 categories x 10 points
| | |
|---|---|
| **Source** | Requirements v1.0 §2.1 |
| **Status** | LOCKED |
| **Layer** | Server-side, `farm-ratings` module (`recordAuditRating` + `CHECK (score BETWEEN 0 AND 10)` per category row), called from the `audits` completion transaction; `farm_ratings.source_audit_id` UNIQUE (`db/migrations/0028_farm_rating_source_audit.sql`) |
| **Scope** | Track 1 (accelerated ahead of the original phase plan; see `apps/api/src/modules/farm-ratings/`) |

**Rule.** Farm rating totals 100 points across exactly 10 named categories (Certification, Soil & Land, Farming Practices, Environmental, Produce Quality, Traceability, Social & Labor, Financial, Market Relations, Innovation), each capped at 10. A rating with a missing category is incomplete, not zero.

**Source of the rating (product decision, 2026-10-01 — supersedes the manual scoring endpoint).** The farm rating is derived from completed INTERNAL audits ONLY. There is no manual rating entry: `PUT /admin/farmers/{id}/rating` and the `farmer.rating.edit` permission were removed (this departs from reqs 6.1's Farmer-Admin own-zone edit; recorded in `docs/rbac.json` `conflicts`). When an INTERNAL audit is completed, the same transaction creates a new `COMPLETE` farm rating: the audit's 10 category scores (and remarks) copied to `farm_rating_scores`, `total_score` = direct sum, tier from `rating_tier_config` (BR-04), `rated_by`/`scored_by` = the completing admin, `period_label` = `<fiscalYear> Q<quarter>`, linked by `source_audit_id` (unique: one audit, at most one rating). If the rating cannot be written the audit is not completed. EXTERNAL audits create no rating; red-flag, cancel and reschedule never touch ratings. The newest rating is the current one (and the `farmers.overall_rating` cache); every earlier rating — including legacy manual `CYCLE-n` rows, which read back as `source: MANUAL` — is kept unchanged as history.

**Manual rating edit reinstated (owner decision 2026-11-09; status: reinstated by owner decision, details open).** The 2026-10-01 removal above is superseded in part: the permission `farmer.rating.edit` exists again in `docs/rbac.json`, granted to SUPER_ADMIN and TOHFA_ADMIN (`all`) and to no other role (FARMER_ADMIN stays `none`). Owner words: "Edit Rating: super admin and tohfa admin can edit." Which values can be edited, whether a reason is mandatory, audit logging (BR-35) and the interaction with the audit-derived rating are NOT decided; see *Open contradictions* #36. Until they are decided, no behaviour is specified beyond the grant. No endpoint exists yet; the mobile Save is not wired.

**Failure mode if unenforced.** Ratings become incomparable between farms and the tier assignment derived from them is meaningless.

**Test contract.**
- `BR-06a` Submitting a category score of 11 → 422, `code: SCORE_OUT_OF_RANGE` (on the audit score sheet, and again when a rating is recorded from an audit).
- `BR-06b` The 10 categories are seeded reference data; a rating referencing an 11th category id (or missing or repeating one) is rejected.
- `BR-06c` Completing an INTERNAL audit creates a `COMPLETE` rating with the audit's 10 scores, the direct-sum total and the config tier, linked by `source_audit_id`, with an `audit_log` row in the same transaction.
- `BR-06d` Completing an EXTERNAL audit creates no rating; red-flag, clear, cancel and reschedule never touch ratings.
- `BR-06e` No manual path exists: `PUT /admin/farmers/{id}/rating` is 404 and `docs/rbac.json` has no farm-rating write permission; the read endpoints still work for admins (zone-scoped) and farmers (own only).
- `BR-06f` A second INTERNAL completion adds a new current rating and leaves earlier rating rows and scores unchanged (history).
- `BR-06g` Atomicity: if creating the rating fails, the audit stays `IN_PROGRESS` and nothing partial is written.

---

### BR-07 — Listing price must not exceed the fair price ceiling
| | |
|---|---|
| **Source** | Requirements v1.0 §2.2; FR-F08 ("validated server-side") |
| **Status** | LOCKED |
| **Layer** | Server-side, listing-create and listing-update paths, validated against the ceiling effective on the submission date |
| **Scope** | Track 1 |

**Rule.** A produce listing's asking price per kg MUST be less than or equal to the fair price ceiling in effect for that crop and grade. The ceiling row used for validation is stored on the listing.

**Failure mode if unenforced.** The platform's core price-fairness promise is void; customers are charged above the association's own ceiling and the ceiling becomes advisory.

**Test contract.**
- `BR-07a` Ceiling Rs 100/kg, listing at Rs 100.01 → `POST /listings` returns 422, `code: PRICE_ABOVE_CEILING`.
- `BR-07b` Listing at exactly the ceiling is accepted; the accepted listing stores the `fair_price_id` it was validated against.
- `BR-07c` A ceiling lowered after acceptance does not retroactively invalidate an accepted listing.
  - Note (owner decision D4 pending confirmation): existing `PENDING_APPROVAL`, `COUNTER_OFFERED`, and `ACCEPTED` listings remain valid when a bulk update lowers the ceiling (`BR-281d`).
- `BR-07d` An admin counter-offer or farmer counter-back priced above the fair price ceiling is refused with 422, `code: PRICE_ABOVE_CEILING`.

---

### BR-08 — Fair price ceiling is set by Super Admin only
| | |
|---|---|
| **Source** | Requirements v1.0 §2.2, §6.1 |
| **Status** | LOCKED |
| **Layer** | Server-side, `pricing.fair_price.set` permission check on the write endpoint |
| **Scope** | Track 1 |

**Rule.** Only SUPER_ADMIN may create or change a fair price ceiling. TOHFA_ADMIN explicitly may not, despite being the operational head. Update frequency (daily or weekly) is an open client decision; the model stores an effective-date range either way.

**Failure mode if unenforced.** The one price control reserved to the association's top authority leaks to operations staff, and the price history — the audit trail of that control — becomes untrustworthy.

**Test contract.**
- `BR-08a` TOHFA_ADMIN calls the ceiling-write endpoint → 403, `code: FORBIDDEN`.
- `BR-08b` Ceiling rows are append-only with non-overlapping effective ranges per `(crop, grade)`; an overlapping insert is rejected by the DB constraint, not only by the service.
- `BR-08c` Database append-only guard: triggers reject DELETE and any UPDATE except closing `effective_to`/`updated_at` on `fair_prices` and `retail_prices`.

---

### BR-09 — Retail price must be at or below the ceiling
| | |
|---|---|
| **Source** | Requirements v1.0 §6.1, FR-A02 ("based on fair price ceiling set by SA"); owner decision 2026-11-10 (only Super Admin sets the price) |
| **Status** | DERIVED |
| **Layer** | Server-side, retail-price write path |
| **Scope** | Track 1 |

**Rule.** Only SUPER_ADMIN sets the customer-facing retail price (owner decision 2026-11-10; TOHFA_ADMIN may read retail prices but not set them). It MUST NOT exceed the fair price ceiling for that crop and grade in effect on the price's start date.

**Failure mode if unenforced.** TOHFA resells above the ceiling it imposes on farmers — an indefensible position for a farmers' association.

**Test contract.**
- `BR-09a` Ceiling Rs 100, retail price Rs 120 → 422, `code: PRICE_ABOVE_CEILING`.
- `BR-09b` Lowering a ceiling below an active retail price surfaces the affected retail rows in the response; it does not silently leave them live.
  - Note (owner decision D5 pending confirmation): applies to both `POST /fair-prices` and `POST /fair-prices/bulk`.

**Note (owner decision 2026-12-11).** With no retail price the customer pays the ceiling; with neither, the product is not sold and the API never invents a price. See BR-283.

---

### BR-10 — Counter-offer response window is 24 hours
| | |
|---|---|
| **Source** | Requirements v1.0 §2.2; FR-F08 |
| **Status** | LOCKED |
| **Layer** | Server-side, `counter_offers.expires_at = created_at + 24h` plus an expiry job |
| **Scope** | Track 1 |

**Rule.** A farmer has 24 hours from the admin's counter-offer to respond. After expiry the offer is `expired` and neither party may act on it; the listing returns to its prior state.

**Failure mode if unenforced.** Listings sit in limbo, warehouse allocation planning has no committed supply, and farmers can accept a stale price days later.

**Test contract.**
- `BR-10a` Responding at `expires_at + 1s` → 409, `code: COUNTER_OFFER_EXPIRED`.
- `BR-10b` The expiry job transitions untouched offers to `expired` and is idempotent when re-run.
- `BR-10` (quality counter-offer at goods receipt, `POST /admin/goods-receipts/{id}/counter-offer`, `apps/api/src/modules/goods-receipts/goods-receipts.counter-offer.test.ts`, real PostgreSQL) The offer is written on the listing behind the receipt's purchase order (`listing_id`, `actor = ADMIN`, `actor_user_id`, `goods_receipt_id`) and returns the documented `CounterOffer` body; `expires_at` follows `system_config.counter_offer_window_hours` (changed to 6 inside the test transaction → 6 hours) and an invalid value is a 500 with nothing written; the round continues the listing's rounds and is 409 `COUNTER_LIMIT_REACHED` when all 4 are used (BR-11); a second offer while one is PENDING is 409 `CONFLICT`; a listing that is not ACCEPTED is 409 `INVALID_STATE_TRANSITION`; the receipt keeps its quantities and rejection reason; the farmer can accept, reject or counter it through the listing endpoints; a farmer reject or an expiry returns a listing that has a purchase order to ACCEPTED, while a listing without one still returns to PENDING_APPROVAL.

**Note (2026-10-11, UNCONFIRMED default, owner decision pending).** "Quality counter-offer at goods receipt" is listed under Rules NOT enforced in Track 1 as a second counter-offer surface. Its endpoint existed but could never run: its INSERT named columns `counter_offers` does not have. It was repaired with the smallest behaviour that fits this rule and BR-11 instead of a new rule: the quality counter-offer is one more round of the listing negotiation (same `system_config` window, same round ceiling, one PENDING offer per listing), linked to its receipt by the nullable `counter_offers.goods_receipt_id` (db/migrations/0058). "Prior state" is read as ACCEPTED for a listing that already has a purchase order. Not decided and not built: whether the quality round should have its own budget instead of sharing the listing's 4 rounds; what an accepted, rejected or lapsed quality offer does to the goods receipt status (it stays COUNTER_OFFERED, which keeps it out of payout dues), the purchase order price and the payout; and any limit on the offered price or quantity. (Amended 2026-10-14: the STOCK side is now decided, see BR-106: an accepted quality offer stocks a receipt that is not stocked yet; a reject or a lapse stocks nothing.)

---

### BR-11 — Counter-offers may be countered back at most 3 times
| | |
|---|---|
| **Source** | Requirements v1.0 FR-F08 |
| **Status** | LOCKED |
| **Layer** | Server-side, counter-offer service; `round` column with `UNIQUE(listing_id, round)` |
| **Scope** | Track 1 |

**Rule.** After the admin's counter, the farmer may counter back up to 3 times. On the 4th attempt the farmer must accept or reject.

**Failure mode if unenforced.** Unbounded haggling loops hold produce off the market past its shelf life.

**Test contract.**
- `BR-11a` A 4th farmer counter on the same listing → 409, `code: COUNTER_LIMIT_REACHED`.
- `BR-11b` Round numbers are contiguous from 1; a concurrent double-submit cannot create two rows with the same round.

---

### BR-12 — Reserve allocation is 70 / 10 / 10 / 10
| | |
|---|---|
| **Source** | Requirements v1.0 §2.2 |
| **Status** | LOCKED |
| **Layer** | Server-side, allocation service on batch intake; percentages read from config |
| **Scope** | Track 1 |

**Rule.** Received stock is allocated Online 70%, Live B2C Market 10%, Reserve (marriages/functions) 10%, Buffer 10%. Percentages are configuration, settable by SUPER_ADMIN only, and MUST sum to 100.

**Failure mode if unenforced.** The online channel oversells stock physically committed to market day or reserve, producing cancellations at pickup.

**Test contract.**
- `BR-12a` A 1000 kg batch produces bucket quantities 700/100/100/100; rounding remainder lands in Buffer, never lost.
- `BR-12b` Saving percentages that sum to 99 or 101 → 422, `code: ALLOCATION_SUM_INVALID`.
- `BR-12c` An online order for more than the Online bucket's available quantity → 409, `code: INSUFFICIENT_ALLOCATION`; it does not draw from Reserve.

**Interaction with DIRECT counter sales (owner decision 2026-10-11).** The buckets limit the ONLINE and LIVE_MARKET channels only; BR-12c stands. A DIRECT counter sale (BR-95) is **not** bucket-limited: it may draw any ACTIVE sellable stock of the batch, including stock the Online and Live Market buckets were allocated, and it does not decrement any allocation row. When it does, a later Online or Live Market consumption of that stock is refused 409 at the stock ledger (BR-95k), never by letting stock go negative; availability reads of those buckets are capped by the batch's unclaimed shelf (BR-100).

---

### BR-13 — B2B and Horeca draw from consolidated inventory
| | |
|---|---|
| **Source** | Requirements v1.0 §2.2; Matrix §7 (`Manage B2B/Horeca Manual allocation`) |
| **Status** | CONTESTED |
| **Layer** | Server-side, allocation service |
| **Scope** | Deferred |

**Rule.** Requirements say B2B/Horeca allocation is automatic from consolidated inventory; the matrix says it is a manual admin action. The 70/10/10/10 split has no B2B/Horeca bucket, so the source of those units is undefined. No B2B/Horeca allocation path is implemented until the client resolves this.

**Failure mode if unenforced.** B2B orders silently consume the Buffer or Reserve buckets, breaking BR-12 without any audit trail of the decision.

**Test contract.**
- `BR-13a` No code path decrements the Reserve or Buffer bucket for a B2B/Horeca order in Track 1.
- `BR-13b` B2B/Horeca order endpoints return 501 in Track 1.

---

### BR-14 — Farmer subscription is Rs 500/year with a free tier
| | |
|---|---|
| **Source** | Requirements v1.0 §2.2 |
| **Status** | LOCKED |
| **Layer** | Server-side, subscription service; free-tier limits checked in the listing-create path |
| **Scope** | Deferred |

**Rule.** A farmer subscription costs Rs 500 per year. A free tier exists with limits. The limits themselves are undefined in both source documents and MUST NOT be invented in code.

**Failure mode if unenforced.** Either every farmer is gated by a limit nobody agreed to, or the paid tier has no value and the revenue line is fictional.

**Test contract.**
- `BR-14a` Subscription amount and period come from config, not literals.
- `BR-14b` Free-tier gating is a single named check with no thresholds set; enabling it requires a config value that ships unset.

---

### BR-15 — Four sales channels
| | |
|---|---|
| **Source** | Requirements v1.0 §2.2 |
| **Status** | LOCKED, AMENDED 2026-10-11 (D1) |
| **Layer** | Server-side, order service; `orders.channel` enum |
| **Scope** | Deferred (Online); Direct and Market enabled for Sub Warehouse Admin by BR-85 |

**Amended 2026-10-11 by owner decision D1 (see BR-85).** `orders.channel` gains a fifth value, `DIRECT` (at-counter sale). Direct and Market sales are now allowed for a Sub Warehouse Admin; Horeca and B2B creation is still rejected with 501. The original text is kept below; struck-through intent is marked "(superseded)".

**Rule.** The platform sells through exactly four channels: Online, Market (live market day), Horeca, B2B. Every order carries its channel. Track 1 implements Online only; the other three are rejected rather than silently treated as Online. (superseded in part: Track 1 now implements Online, Market and Direct; Horeca and B2B are still rejected rather than silently treated as Online. `DIRECT` is a fifth `orders.channel` value alongside the four named channels.)

**Failure mode if unenforced.** Channel revenue reporting and allocation both become unattributable, and GST treatment (inclusive for retail, exclusive for B2B) is applied to the wrong orders.

**Test contract.**
- `BR-15a` `orders.channel` is non-nullable and constrained to the five values (the original four plus `DIRECT`, amended 2026-10-11).
- `BR-15b` An order created with channel `b2b` in Track 1 → 501, not an Online order. (Unchanged by the amendment; `horeca` is likewise 501.)
- `BR-15c` (added 2026-10-11) A `DIRECT` or `MARKET` order is accepted from a Sub Warehouse Admin through `POST /sales` (BR-85), and never from the customer order path.

---

### BR-16 — Customer view is farm-anonymous
| | |
|---|---|
| **Source** | Requirements v1.0 §2.3, FR-F08; Matrix P2 |
| **Status** | LOCKED |
| **Layer** | Server-side, catalog/order serializers for CUSTOMER-authenticated requests |
| **Scope** | Track 1 |

**Rule.** A customer sees only produce grade, certification badges and TOHFA branding. No farmer name, farmer id, farm name, village, GPS coordinate, FMB polygon or photo containing farm identity may appear in any customer-facing response, including order history, invoices and support threads.

**Failure mode if unenforced.** TOHFA's aggregator position collapses — customers transact with farmers directly — and farmer PII is published to the public app.

**Test contract.**
- `BR-16a` `GET /catalog/:id` as CUSTOMER returns a payload containing no key from the farmer-identity denylist (asserted field-by-field, not by eyeballing).
- `BR-16b` A customer invoice PDF contains TOHFA as the seller, never the farmer.
- `BR-16c` Guessing an internal listing id via a customer-scoped endpoint does not expose `farmer_id`.

---

### BR-17 — Wallet-first checkout
| | |
|---|---|
| **Source** | Requirements v1.0 §2.3, FR-C04. **Amended by owner decision 2026-12-15 (all payment methods wanted)**: gateway methods added beside the wallet (BR-315..BR-319) |
| **Status** | LOCKED (as amended 2026-12-15) |
| **Layer** | Server-side, checkout service |
| **Scope** | Track 1 |

**Rule.** The wallet is the primary payment method and is still the first one offered. A WALLET checkout debits the wallet; if the balance is insufficient the response instructs a top-up for the shortfall. Since the 2026-12-15 amendment the customer may instead pay the order by UPI, card or net banking through the payment gateway (BR-315..BR-317); CASH is not offered for customer checkout (BR-318). Whatever the method, an order is never confirmed with an unpaid balance: a gateway order stays `PENDING_PAYMENT` until the server has verified the captured payment (BR-316, BR-319).

**Amendment note (2026-12-15).** Before the amendment every non-wallet method was refused with 501 ("WALLET only, Track 1"). UPI / CARD / NETBANKING are now accepted by `POST /orders` and `POST /orders/quote`; CASH is refused with 422 `PAYMENT_METHOD_DISABLED`. The WALLET path (debit, invoice, `order.confirmed`, replay) is unchanged.

**Failure mode if unenforced.** Orders confirm against money that does not exist; the wallet ledger and order ledger diverge and reconciliation becomes manual forever.

**Test contract.**
- `BR-17a` Wallet Rs 200, cart Rs 500 → checkout returns 402, `code: WALLET_INSUFFICIENT`, `shortfall: 300`; no order row is created.
- `BR-17b` A successful checkout writes exactly one debit row to `wallet_transactions`; a retried request with the same idempotency key does not write a second.

---

### BR-18 — Cash top-up credits the wallet server-side after the fiscal cash tag
| | |
|---|---|
| **Source** | Requirements v1.0 §2.3, §2.4, FR-A05 |
| **Status** | LOCKED |
| **Layer** | Server-side, cash-top-up endpoint; wallet ledger insert + SMS dispatch in one transaction boundary |
| **Scope** | Track 1 |

**Rule.** Customer hands cash to a warehouse admin, the admin marks the fiscal cash tag, and only then does the server credit the wallet and send the SMS confirmation. The client app never asserts the credit.

**Failure mode if unenforced.** Wallet balance can be created without cash having been received — a direct route to fraud with no paper trail.

**Test contract.**
- `BR-18a` A top-up request without a fiscal cash tag → 422, `code: FISCAL_TAG_REQUIRED`; no ledger row.
- `BR-18b` The credit row records the acting admin id and the warehouse id; both are non-nullable.
- `BR-18c` SMS dispatch failure does not roll back a completed credit, and the credit is not double-written on retry.
- `BR-18d` (2026-10-14) The cash top-up claims its `Idempotency-Key` before inserting anything. Replaying the same key with the same body returns the original 201 response (not 409 for the already-used fiscal cash tag) and leaves exactly one `topups` row and one wallet credit; the same key with a different body is 409 `IDEMPOTENCY_KEY_REUSED` and writes nothing; a missing key is 422 `VALIDATION_FAILED`. A used fiscal cash tag under a NEW key is still 409 `CONFLICT`. Keys are retained 24 hours (`IdempotencyKeyHeader`); a replay after that is treated as a new request and meets the fiscal-tag 409.
- `BR-18e` (2026-10-26) Marking the fiscal cash tag is its own permission, `wallet.cash_topup.fiscal_tag` in `docs/rbac.json` ("Mark the fiscal cash tag that triggers the server-side wallet credit"). Every cash top-up carries the tag (BR-18a), so `POST /admin/wallets/{customerId}/cash-topup` requires BOTH `wallet.cash_topup.fiscal_tag` and `wallet.cash_topup.process`, each through `requirePermission` (fiscal tag first; the process scope is the one handed to the service). A role that holds `process` but not `fiscal_tag` is 403 `FORBIDDEN` and nothing is written. Today every role granted `process` is also granted `fiscal_tag`, so no current caller changes outcome; the gate closes the gap for the day the grants diverge. Interpretation note: the sources describe one step ("the admin marks the fiscal cash tag, and only then does the server credit"), so the code gates that single endpoint rather than a separate two-step "record, then tag" flow, which no source or endpoint defines. Test: `apps/api/src/modules/topup/topup.fiscal-tag.test.ts`.

---

### BR-19 — Cash top-up is capped at Rs 10,000 per transaction
| | |
|---|---|
| **Source** | Requirements v1.0 §2.4; Matrix §8 |
| **Status** | LOCKED |
| **Layer** | Server-side, cash-top-up endpoint |
| **Scope** | Track 1 |

**Rule.** A single cash top-up MUST NOT exceed Rs 10,000. Per-day and per-customer caps are undefined in both documents and MUST NOT be invented.

**Failure mode if unenforced.** Large unbanked cash amounts enter the platform in one step at a warehouse counter, with obvious AML and cash-handling exposure.

**Test contract.**
- `BR-19a` Cash top-up of Rs 10,000.01 → 422, `code: CASH_LIMIT_EXCEEDED`.
- `BR-19b` Rs 10,000 exactly is accepted; two consecutive Rs 10,000 top-ups are both accepted (no undefined daily cap is enforced).
- `BR-19c` (2026-10-26) The amount is compared with the cap exactly, in integer paise through the `Money` helpers (`greaterThan`), never as `Number()` floats: an amount one paisa above the cap is refused at any magnitude, and a cap written `10000`, `10000.0` or `10000.00` behaves the same.
- `BR-19d` (2026-10-26) The cap is `system_config.cash_topup_cap` only; there is no literal fallback. A missing cap, or one that is not a money value (e.g. `10,000.00`, which `Number()` turned into NaN so every amount passed), fails closed: 500 `INTERNAL`, nothing written.

---

### BR-20 — Handover requires a 4-digit OTP
| | |
|---|---|
| **Source** | Requirements v1.0 §2.3, FR-C05 |
| **Status** | LOCKED |
| **Layer** | Server-side, fulfilment endpoint; OTP hashed at rest, verified server-side |
| **Scope** | Track 1 |

**Rule.** An order is marked delivered or picked up only after a warehouse admin submits the customer's 4-digit OTP and the server verifies it. The OTP is generated server-side per order and never returned to the verifying admin.

**Failure mode if unenforced.** Goods are marked delivered without the customer receiving them; refunds and RMA volume are driven by a status nobody verified.

**Test contract.**
- `BR-20a` Wrong OTP → 422, `code: OTP_INVALID`; order status unchanged.
- `BR-20b` The fulfilment response payload never contains the OTP value; only its verification outcome.
- `BR-20c` Note for review: FR-C05 says the OTP is "shared with warehouse staff", which defeats the check. Implemented as customer-held; flagged in *Open contradictions*.

---

### BR-21 — Dual fulfilment: warehouse pickup and home delivery
| | |
|---|---|
| **Source** | Requirements v1.0 §2.3 ("dual fulfilment"); Matrix P9 (pickup only); owner decision 2026-11-16 (Dual Fulfilment) |
| **Status** | RESOLVED: owner decision 2026-11-16 (Dual Fulfilment) |
| **Layer** | Server-side, order-create and fulfilment paths |
| **Scope** | Track 1 (dual fulfilment) |

**Rule.** Every order MUST offer warehouse pickup or home delivery as a fulfilment option (Dual Fulfilment, resolved 2026-11-16). Warehouse pickup orders transition from `PACKED` to `READY_FOR_PICKUP` via empty dispatch payload, while delivery orders require a delivery partner assignment and transition from `PACKED` to `OUT_FOR_DELIVERY`.

**Failure mode if unenforced.** Either the whole delivery fleet capability is built against a client who wanted pickup only, or customers are promised a delivery slot no one can serve, or pickup orders are dispatched to drivers.

**Test contract.**
- `BR-21a` Every order created in Track 1 has `fulfilment_type = PICKUP` or `DELIVERY` with a `warehouse_id`.
- `BR-21b` Dual fulfilment: `POST /admin/orders/{id}/dispatch` accepts `{ deliveryPartnerId, slot }` and transitions a `PACKED` delivery order to `OUT_FOR_DELIVERY`, persisting partner assignment, history, and audit log. Any attempt to dispatch an order whose fulfilment type is `PICKUP` with delivery parameters or to `OUT_FOR_DELIVERY` is refused with 409 `INVALID_STATE_TRANSITION` and writes nothing.

**Change (2026-11-16, owner decision).** Pickup AND home delivery are both offered at checkout; `BR-21a` is superseded by BR-161 (a delivery order is `fulfilment_type = DELIVERY` with the customer's own address, a date and a slot; every order still names a `warehouse_id`). `BR-21b` is unchanged: no driver assignment and no `OUT_FOR_DELIVERY` transition is built. Payment stays wallet-only (BR-17).

**Change (2026-11-16, owner decision).** Pickup AND home delivery are both offered at checkout; `BR-21a` is superseded by BR-161 (a delivery order is `fulfilment_type = DELIVERY` with the customer's own address, a date and a slot; every order still names a `warehouse_id`). `BR-21b` is unchanged: no driver assignment and no `OUT_FOR_DELIVERY` transition is built. Payment stays wallet-only (BR-17).

---

### BR-22 — Cart items are locked for 24 hours
| | |
|---|---|
| **Source** | Requirements v1.0 FR-C04 |
| **Status** | DERIVED |
| **Layer** | Server-side, cart service; reservation released by an expiry job |
| **Scope** | Track 1 |

**Rule.** Adding an item to a cart reserves that quantity against the Online allocation bucket for 24 hours. On expiry the reservation is released back to the bucket.

**Failure mode if unenforced.** Either stock is oversold to two customers at once, or abandoned carts permanently hold inventory hostage.

**Test contract.**
- `BR-22a` Adding 5 kg reduces the Online bucket's available quantity by 5 kg immediately.
- `BR-22b` After 24 hours with no checkout, the expiry job returns the 5 kg and the cart line is marked expired; the job is idempotent.

---

### BR-23 — Four fixed warehouses
| | |
|---|---|
| **Source** | Requirements v1.0 §2.4 |
| **Status** | LOCKED |
| **Layer** | Server-side, seeded reference data; warehouse creation is not an API in Track 1 |
| **Scope** | Track 1 (seeded), management UI deferred |

**Rule.** There are exactly four warehouses: Ooty, Coonoor, Kotagiri, Gudalur Market. Warehouse ids are stable and referenced by stock, orders, assignments and cash top-ups.

**Failure mode if unenforced.** Ad-hoc warehouse rows fragment the stock ledger and break Sub Warehouse Admin scoping, which keys on `warehouse_id`.

**Test contract.**
- `BR-23a` The seed produces exactly 4 warehouse rows with stable codes.
- `BR-23b` No public endpoint creates a warehouse in Track 1.

See also BR-66.

---

### BR-24 — Warehouses hold consolidated inventory across all farmers
| | |
|---|---|
| **Source** | Requirements v1.0 §2.4 |
| **Status** | LOCKED |
| **Layer** | Server-side, stock ledger — batch rows keep farmer provenance, stock availability is computed per warehouse/crop/grade |
| **Scope** | Track 1 |

**Rule.** Once received, produce is pooled by warehouse, crop and grade for selling purposes. Farmer provenance stays on the batch for payout and traceability but never scopes availability.

**Failure mode if unenforced.** Either availability is fragmented per farmer (customers see 40 tiny lots), or provenance is dropped and farmer payout cannot be computed from what was sold.

**Test contract.**
- `BR-24a` Two batches of the same crop/grade from different farmers in one warehouse present as a single availability figure.
- `BR-24b` Every stock ledger row still resolves to its originating `batch_id` and `farmer_id`.

---

### BR-25 — Each warehouse has its own Sub Warehouse Admin
| | |
|---|---|
| **Source** | Requirements v1.0 §2.4; Assumption 1 (5 admins including standby) |
| **Status** | DERIVED |
| **Layer** | Server-side, `user_roles.warehouse_id` NOT NULL when role = SUB_WH_ADMIN |
| **Scope** | Deferred (modelled, no staffing UI) |

**Rule.** A SUB_WH_ADMIN assignment MUST name exactly one warehouse. An assignment without a warehouse is invalid.

**Failure mode if unenforced.** A Sub Warehouse Admin with a null warehouse either sees nothing or, worse, everything — BR-30 depends entirely on this field being present.

**Test contract.**
- `BR-25a` Creating a SUB_WH_ADMIN without `warehouse_id` → 422, `code: WAREHOUSE_REQUIRED`.
- `BR-25b` The DB constraint rejects the same row inserted directly.

---

### BR-26 — Inter-warehouse transfers only by Main Warehouse Admin and Super Admin
| | |
|---|---|
| **Source** | Requirements v1.0 §2.4, §6.2, FR-A04 |
| **Status** | LOCKED |
| **Layer** | Server-side, `transfer.inter_warehouse.initiate` permission check |
| **Scope** | Track 1 since 2026-10-12: the transfer endpoints are BR-102 (`apps/api/src/modules/warehouse-transfers/`) |

**Rule.** Only SUPER_ADMIN and MAIN_WH_ADMIN may initiate an inter-warehouse transfer. TOHFA_ADMIN may not, despite outranking MAIN_WH_ADMIN, and SUB_WH_ADMIN may not move stock out of its own warehouse. Receiving a transfer is a separate, wider permission.

**Failure mode if unenforced.** Stock moves between warehouses with no accountable initiator; a Sub Warehouse Admin can empty their own site to hide a shortfall.

**Test contract.**
- `BR-26a` TOHFA_ADMIN calls transfer-initiate → 403.
- `BR-26b` SUB_WH_ADMIN calls transfer-initiate for its own warehouse → 403.

---

### BR-27 — Customers may pick up from any warehouse
| | |
|---|---|
| **Source** | Requirements v1.0 §2.4, FR-C04 |
| **Status** | LOCKED |
| **Layer** | Server-side, order-create path validates the chosen warehouse against the 4 seeded rows |
| **Scope** | Track 1 |

**Rule.** A customer selects any one of the four warehouses for pickup; there is no geographic restriction on which warehouse a customer may choose. Stock availability is then evaluated against that warehouse.

**Failure mode if unenforced.** Customers are silently bound to a "home" warehouse the requirements never specified, or orders are placed against a warehouse that does not hold the stock.

**Test contract.**
- `BR-27a` A customer whose profile prefers Ooty can place a pickup order at Gudalur.
- `BR-27b` Ordering against a warehouse with insufficient allocated stock → 409, `code: INSUFFICIENT_ALLOCATION`, evaluated per warehouse.

---

### BR-28 — Admin creation is strictly hierarchical
| | |
|---|---|
| **Source** | Requirements v1.0 §2.5, §6.4 |
| **Status** | LOCKED |
| **Layer** | Server-side check on the admin-create endpoint (`creationRules` in `rbac.json`) |
| **Scope** | Track 1 |

**Rule.** SUPER_ADMIN is created only by SUPER_ADMIN. TOHFA_ADMIN only by SUPER_ADMIN. FARMER_ADMIN by SUPER_ADMIN or TOHFA_ADMIN. MAIN_WH_ADMIN only by SUPER_ADMIN. SUB_WH_ADMIN by SUPER_ADMIN, TOHFA_ADMIN or MAIN_WH_ADMIN. Every other combination is denied.

**Failure mode if unenforced.** Privilege escalation in one request — a Main Warehouse Admin mints a Super Admin and owns the platform, including the fair price ceiling and payout approval.

**Test contract.**
- `BR-28a` Table-driven test over all 5 target roles x all 5 actor roles (25 cases) asserting exactly the 8 allowed pairs and 17 denials with 403.
- `BR-28b` MAIN_WH_ADMIN creating a SUPER_ADMIN → 403 and an audit log row recording the attempt.

---

### BR-29 — Farmer Admin cannot act on their own listings
| | |
|---|---|
| **Source** | Requirements v1.0 §2.5, FR-A03; Matrix §5, Matrix P3 |
| **Status** | LOCKED |
| **Layer** | Server-side `NOT_OWN_LISTING` predicate on approve, reject and counter-offer; violation auto-routes to another admin |
| **Scope** | Track 1 |

**Rule.** A FARMER_ADMIN is an elected farmer. They MUST NOT approve, reject or counter-offer a listing belonging to themselves or to their own linked farmer account. Such a listing is auto-routed to another eligible admin rather than merely hidden.

**Failure mode if unenforced.** An elected farmer self-approves their own produce at their own price — the exact conflict of interest the elected role was designed to avoid.

**Test contract.**
- `BR-29a` FARMER_ADMIN approves own listing → 403, `code: SELF_APPROVAL_FORBIDDEN`; listing state unchanged.
- `BR-29b` The same listing appears in another eligible admin's queue with `routed_reason: self_approval` set.
- `BR-29c` Counter-offer and reject paths return the same denial, not just approve.
- `BR-29d` rejectListing persists reasonCode directly on `produce_listings.rejection_reason_code` and returns rejectionReasonCode on listing views.

---

### BR-30 — Sub Warehouse Admin is scoped to one warehouse
| | |
|---|---|
| **Source** | Requirements v1.0 §2.5 ("server-side query filter"); Matrix P4 |
| **Status** | LOCKED |
| **Layer** | Server-side, warehouse predicate injected into every query in the data layer — not a controller check |
| **Scope** | Track 1 |

**Rule.** Every read and write performed by a SUB_WH_ADMIN MUST be filtered by their assigned `warehouse_id`. Cross-warehouse rows return empty results, not 403 — the existence of other warehouses' data is not disclosed.

**Failure mode if unenforced.** One warehouse's staff read and adjust another warehouse's stock, orders and cash logs; a 403 instead of an empty result also leaks which record ids exist.

**Test contract.**
- `BR-30a` SUB_WH_ADMIN of Ooty lists stock → only Ooty rows; count matches a direct query filtered by Ooty.
- `BR-30b` SUB_WH_ADMIN of Ooty fetches a Coonoor batch by id → 404 with an empty body, never 403.
- `BR-30c` A write against a Coonoor row is rejected even when the id is valid and guessed correctly.

**Note (2026-10-11).** The filter applies whatever level `docs/rbac.json` grants. SUB_WH_ADMIN holds `inventory.goods_receipt.record`, `inventory.quality_check.perform` and `inventory.quality.counter_offer` at `all`, and `scopedWhere` adds no warehouse clause at `all`, so the goods-receipt service first narrows a scope that carries assigned warehouses to them. A Main admin confined to one warehouse is narrowed the same way; a Main, Super or Tohfa admin with no assigned warehouse sees all four. Another warehouse's receipt or purchase order, or a warehouse named on create, is the same 404 as an id that does not exist, on reads and writes alike, and nothing is written; a `warehouseId` list filter naming a warehouse the caller cannot reach is an empty 200 page (cross-scope list = empty result set, root CLAUDE.md section 2.1). Tests: `BR-30: ...` in `apps/api/src/modules/goods-receipts/goods-receipts.test.ts`.

**Note (2026-10-11, returns).** The same leak existed in Returns & Issues (BR-61): `rma.request.process` and `inventory.quality_check.perform` are `all` for SUB_WH_ADMIN, so a Sub Warehouse Admin could list, read, inspect, approve, reject and refund any warehouse's returns. The returns service now narrows a scope that carries assigned warehouses to them before every read and write; another warehouse's return is the same 404 as an unknown id, and the list holds only the caller's warehouses. Tests: `BR-30: ...` in `apps/api/src/modules/returnRequests/returnRequests.scope.test.ts` (real repo and SQL inside a rolled-back transaction).

**Note (2026-10-11, invoices).** A Sub Warehouse Admin's invoices (`invoice.view_own` at `own`) are those of orders placed at its assigned warehouse (`invoices.order_id` → `orders.warehouse_id`), on the list, the detail and the PDF download alike; another warehouse's invoice is the same 404 as an unknown id. An invoice with no order (purchase or payout invoice) has no warehouse and is not shown to a Sub Warehouse Admin (unconfirmed default). Before this date the invoice list returned nothing to a Sub Warehouse Admin. Tests: `BR-30: ...` in `apps/api/src/modules/invoices/invoice-access.test.ts`.

**Note (2026-10-13, inventory list paging).** `GET /admin/batches`, `GET /admin/stock-ledger` and `GET /admin/allocations` page with an opaque keyset cursor on `(created_at, id)` that matches their `ORDER BY created_at DESC, id DESC`, the same scheme as the wallet and admin-order lists. Their cursor used to be the last row's id alone, which skipped or repeated rows (uuids are not time-ordered) and turned a non-uuid cursor into a 500. Contract: paging with any page size returns every row exactly once in order, including rows whose `created_at` ties to the microsecond; a cursor the list did not produce (a bare uuid, garbage, another list's cursor) is 422 `VALIDATION_FAILED`. Tests: `BR-30` (batches), `BR-37` (stock ledger) and `BR-12` (allocations) in `apps/api/src/modules/inventory/inventory.paging.test.ts`.

**Note (2026-10-23, audit log; owner-confirmed 2026-10-23).** `GET /admin/audit-log` (`auditlog.view`) applies `own` as a WHERE clause on `audit_log.warehouse_id`. For a MAIN_WH_ADMIN `own` means ONLY its assigned warehouse, not all four warehouses (owner decision 2026-10-23, resolving the rbac.json conflict "Audit log scope for Main Warehouse Admin" and *Open contradictions* #4): a Main admin with no assigned warehouse sees an empty list (fail closed), and an entry tied to no warehouse (`warehouse_id IS NULL`) never matches `own`. Tests: `BR-30: ...` in `apps/api/src/modules/audit-log/audit-log.test.ts`. See BR-35.

See also BR-66.

---

### BR-31 — Payouts over Rs 10,000 require dual approval
| | |
|---|---|
| **Source** | Requirements v1.0 §2.5, §6.3, FR-A02; Matrix P6 |
| **Status** | LOCKED |
| **Layer** | Server-side approval workflow; `payout.approve_above_10k` is SUPER_ADMIN only |
| **Scope** | Track 1 |

**Rule.** A farmer payout of Rs 10,000 or less may be initiated and released by SUPER_ADMIN or TOHFA_ADMIN. Above Rs 10,000 the payout requires a second, distinct approval by a SUPER_ADMIN; the initiator and the approver MUST be different user ids. TOHFA_ADMIN's path above the threshold is escalation, not release.

**Failure mode if unenforced.** A single operational account moves unlimited money out of the association's bank; the dual control the client signed off exists only in the UI.

**Test contract.**
- `BR-31a` TOHFA_ADMIN releases a Rs 10,001 payout → 403, `code: DUAL_APPROVAL_REQUIRED`; payout stays `pending_approval`.
- `BR-31b` The same SUPER_ADMIN who initiated a Rs 10,001 payout cannot approve it → 403, `code: SAME_ACTOR_APPROVAL`.
- `BR-31c` Rs 10,000 exactly follows the single-approval path; the boundary is `> 10000`.

---

### BR-32 — OTP hardening: 6-digit, 60s resend, 3-attempt lockout
| | |
|---|---|
| **Source** | Requirements v1.0 FR-F01 |
| **Status** | LOCKED |
| **Layer** | Server-side, OTP service; attempt counter and resend timestamp stored server-side |
| **Scope** | Track 1 |

**Rule.** Authentication OTPs are 6 digits. A resend may not be requested within 60 seconds of the previous send. After 3 failed verification attempts the challenge is locked and a new challenge is required.

**Failure mode if unenforced.** A 6-digit code with unlimited attempts is brute-forceable in minutes; unlimited resends are an SMS-cost denial-of-wallet vector.

**Test contract.**
- `BR-32a` 4th wrong attempt → 429, `code: OTP_LOCKED`; the challenge cannot be verified afterwards even with the correct code.
- `BR-32b` Resend at 59s → 429, `code: OTP_RESEND_TOO_SOON`; at 61s → accepted.

---

### BR-33 — Aadhaar and mobile are locked fields
| | |
|---|---|
| **Source** | Requirements v1.0 FR-F02; Matrix §2 |
| **Status** | LOCKED |
| **Layer** | Server-side, farmer-profile update path; `farmer.profile.edit_locked_field` is SUPER_ADMIN only |
| **Scope** | Track 1 |

**Rule.** A farmer's Aadhaar number and registered mobile number cannot be changed by the farmer, by TOHFA_ADMIN, or by any warehouse role. Only SUPER_ADMIN may change them, and the change is audit-logged. Aadhaar masking (last 4 vs hidden entirely) is an unresolved client decision; the full number is never returned in any API response.

**Failure mode if unenforced.** Account takeover by mobile-number swap, and uncontrolled mutation of the identity field the whole KYC record hangs on.

**Test contract.**
- `BR-33a` TOHFA_ADMIN patches `aadhaar` or `mobile` on a farmer → 403, `code: FIELD_LOCKED`; other fields in the same request are not applied either.
- `BR-33b` No API response body contains an unmasked Aadhaar number for any role.

> [!NOTE]
> **DRAFT - needs owner approval (Module 9 Proposal)**:
> An exception to the strict mobile field lock is proposed in `docs/change-mobile-design.md` to permit self-service mobile number updates subject to:
> 1. Successful two-step OTP challenge (verification of existing registered number followed by verification of target new number under BR-32 rate limits).
> 2. Immediate revocation of all active sessions and user tokens.
> 3. Security alert dispatch to the prior mobile number.
> 4. Full audit logging under `audit_log` (BR-35).
> Until explicitly approved by the platform owner, the strict lock under BR-33 remains active and enforced.

---

### BR-34 — Reactivating a disabled farmer is Super Admin only
| | |
|---|---|
| **Source** | Matrix §2 |
| **Status** | DERIVED |
| **Layer** | Server-side, `farmer.account.reactivate` permission check |
| **Scope** | Track 1 |

**Rule.** SUPER_ADMIN and TOHFA_ADMIN may disable a farmer account; only SUPER_ADMIN may reactivate one. The asymmetry is deliberate.

**Failure mode if unenforced.** A farmer disabled for a compliance failure is quietly restored by the same operational role that disabled them, with no senior review.

**Test contract.**
- `BR-34a` TOHFA_ADMIN reactivates a disabled farmer → 403.
- `BR-34b` TOHFA_ADMIN disabling the same farmer succeeds — the asymmetry is asserted, not assumed.

---

### BR-35 — The audit trail is append-only
| | |
|---|---|
| **Source** | Matrix P10; Requirements v1.0 §6.4, FR-A01 |
| **Status** | DERIVED |
| **Layer** | Server-side audit middleware on every mutating route; DB revokes UPDATE and DELETE on the audit table |
| **Scope** | Track 1 |

**Rule.** Every mutating action writes an audit row containing actor id, actor role, action code, target, before/after summary and timestamp. Audit rows are immutable: no role, including SUPER_ADMIN, may edit or delete them. SUPER_ADMIN may read and export.

**Failure mode if unenforced.** Every other rule in this document becomes unprovable after the fact — dual approval, self-approval blocking and warehouse scoping all rely on a trustworthy log.

**Test contract.**
- `BR-35a` A direct `UPDATE`/`DELETE` against the audit table as the application DB role fails on permissions.
- `BR-35b` A denied request (403) still produces an audit row recording the attempt.
- Read and export (2026-10-23): `GET /admin/audit-log` (`auditlog.view`) and `GET /admin/audit-log/export` (`auditlog.export`, SUPER_ADMIN only) in `apps/api/src/modules/audit-log/`. The router registers GET routes only. `own` scope is a WHERE clause on `audit_log.warehouse_id` (BR-30): another warehouse's entry, or one tied to no warehouse, is absent from the page, never 403. Owner-confirmed 2026-10-23 (the rbac.json conflict "Audit log scope for Main Warehouse Admin" is resolved): a MAIN_WH_ADMIN's `own` is ONLY its assigned warehouse, so one with no assigned warehouse sees an empty list (not widened to all four warehouses). The export is a CSV capped by `system_config.export_max_rows` (422 over the cap, never truncated) and writes one `auditlog.export` row on the read's transaction. Tests: `BR-30: ...` and `BR-35: ...` in `apps/api/src/modules/audit-log/audit-log.test.ts`.
- `BR-35c` Certificates (`apps/api/src/modules/certifications/certifications.test.ts`): every certificate write writes exactly one `audit_log` row with the same client, inside the write's transaction — `certification.create` (farmer `POST`, after image only), `certification.verify` / `certification.unverify` (admin, before and after images including note, portal reference or reason), `certification.update` / `certification.delete` (farmer, BR-49/BR-50), `certification.admin_update` / `certification.admin_delete` (TOHFA staff, BR-51). Images carry the certificate fields and verification state only (no farmer id, no credentials). A refused write (validation, duplicate number, unknown or deleted id) and a no-op `PATCH` write none, and a unit of work that rolls back takes its audit row with it. Tests: `BR-35c: a farmer recording a certificate writes one certification.create audit row — the farmer as actor, the new certificate as entity, an after image and no before image`; `BR-35c: an admin verify writes one certification.verify audit row — the admin as actor, UNVERIFIED before, VERIFIED after with the note and portal reference`; `BR-35c: an admin unverify writes one certification.unverify audit row — the admin as actor, VERIFIED before, REJECTED after with the reason`; `BR-35c: a write that is refused leaves no audit row — a create refused by BR-48 or by a number on record, a verify or unverify of an unknown or deleted certificate`; `BR-35c (PostgreSQL): create, verify and unverify each write exactly one audit row naming their actor, in the caller's transaction; a unit of work that rolls back leaves no audit row`.

---

### BR-36 — Own-data ownership for farmers and customers
| | |
|---|---|
| **Source** | Matrix P8 |
| **Status** | DERIVED |
| **Layer** | Server-side, owner predicate injected in the data layer for FARMER and CUSTOMER principals |
| **Scope** | Track 1 |

**Rule.** A farmer sees only their own farms, listings, wallet, payouts, invoices and audit history. A customer sees only their own orders, wallet, invoices and tickets. There is no cross-user visibility in either app, in any direction.

**Failure mode if unenforced.** Trivial horizontal privilege escalation — incrementing an id in a mobile app exposes another farmer's finances.

**Test contract.**
- `BR-36a` Farmer A requests Farmer B's listing by id → 404 with empty body.
- `BR-36b` Customer A requests Customer B's order/invoice by id → 404; the invoice PDF endpoint is covered too, not just the JSON one.

**Note (2026-10-11, invoices).** QA found `GET /invoices/{id}` and `GET /invoices/{id}/download` returning any invoice (JSON and PDF) to any logged-in user while `GET /invoices` was scoped. For every role, the detail, the download and `redirect=true` now answer for exactly the invoices the list returns that caller, and 404 with the same body as an unknown id (no PDF bytes, no invoice fields) for every other id; `redirect=true` mints a signed link only after that check. A signed link (`token` + `expires`) needs no bearer token and is 403 when tampered, expired or minted for another invoice; no bearer token and no `token` is 401. Tests: `BR-36: ...` in `apps/api/src/modules/invoices/invoice-access.test.ts`.

---

### BR-37 — Stock movements are ledger-first; adjustments need separate approval
| | |
|---|---|
| **Source** | Requirements v1.0 §6.2; Matrix §7 (`Approve stock adjustment`) |
| **Status** | DERIVED |
| **Layer** | Server-side, append-only `stock_ledger`; adjustment approval permission excludes SUB_WH_ADMIN |
| **Scope** | Track 1 |

**Rule.** Stock quantity is derived from an append-only ledger; no code updates a quantity in place. A SUB_WH_ADMIN may create a manual adjustment for its own warehouse but MUST NOT approve one — approval requires SUPER_ADMIN, TOHFA_ADMIN or MAIN_WH_ADMIN.

**Failure mode if unenforced.** Warehouse shrinkage is self-certified: the same person who loses stock writes it off, and the ledger stops being evidence.

**Test contract.**
- `BR-37a` SUB_WH_ADMIN holds `none` on `inventory.stock_adjustment.approve`, so it cannot approve or reject any adjustment, its own or anyone else's → 403, `code: FORBIDDEN`, stopped at the permission gate before the self-approval check ever runs. A SUPER_ADMIN, TOHFA_ADMIN or MAIN_WH_ADMIN who raised the adjustment gets 403, `code: SELF_APPROVAL_FORBIDDEN`, when they try to approve or reject it themselves. Either way the adjustment stays `pending`.
- `BR-37b` The adjustment changes available quantity only after approval, and does so by inserting a ledger row, not by mutating one.

**Note (2026-10-14, stock adjustment endpoints).** Built in `apps/api/src/modules/stock-adjustments/` (migration `0071_stock_adjustment_decisions.sql`): `POST /admin/stock-adjustments` (create, `PENDING`, `Idempotency-Key`), `GET /admin/stock-adjustments` and `/{id}` (scoped reads; another warehouse is an empty page or the same 404 as an unknown id), `POST /admin/stock-adjustments/{id}/approve` (`Idempotency-Key`) and `/{id}/reject` (reason required). Reads reuse `inventory.stock_adjustment.create` because rbac.json has no view code. Approval inserts one `ADJUSTMENT` ledger row (`ref_type` `stock_adjustment`) through `InventoryService.recordMovement` in the same transaction as the status change and the audit row, and a DB CHECK backs the self-approval rule too; a decided adjustment is frozen by a trigger. UNCONFIRMED defaults: `DAMAGE`, `SHRINKAGE` and `EXPIRY` may only remove stock (only `COUNT_CORRECTION` may add); a removal larger than the current batch balance is refused at creation (409 `STOCK_UNAVAILABLE`); the creator may not reject their own adjustment either; approval does not check cart holds (BR-100), only the ledger's non-negative balance. Tests: `BR-37a`, `BR-37b`, `BR-37` in `apps/api/src/modules/stock-adjustments/stock-adjustments.test.ts`.

---

### BR-38 — No automated processes (manual data entry)
| | |
|---|---|
| **Source** | Matrix P5 |
| **Status** | CONTESTED |
| **Layer** | Product-level constraint; affects reminder jobs, treatment suggestions, weather risk indicators and B2B allocation |
| **Scope** | Deferred / blocked |

**Rule.** The matrix states all data is entered manually by admins, farmers and customers, with no automated processes and dashboards built from database entries. Requirements FR-F06/FR-F07 and §2.2 specify the opposite in four places (auto-reminders, system-suggested treatments, weather-based risk indicators, automatic B2B/Horeca allocation). Nothing in that overlap is built until the client resolves it. Rule-enforcement jobs mandated elsewhere in this document (BR-01 expiry sweep, BR-10 counter-offer expiry, BR-22 cart release) are enforcement, not automation, and remain in scope.

**Failure mode if unenforced.** Weeks are spent building an advisory engine the client believes they did not ask for — or the reminders they expect never exist.

**Test contract.**
- `BR-38a` No scheduled job in Track 1 writes farmer-facing advisory content.
- `BR-38b` The six scheduled jobs in `JOB_REGISTRY` (`certificate-expiry-sweep`, `counter-offer-expiry-sweep`, `daily-cash-reconciliation`, `cart-lock-reaper`, `market-schedule-executor`, `payout-settlement-poll`) are the only scheduled jobs, asserted against the job registry.

---

### BR-39 — OAuth (Google/Facebook) is login/linking only, never a bypass of mobile+OTP
| | |
|---|---|
| **Source** | Product decision, 2026-09-17 (OAuth social-login Phase 1 spec — no Requirements v1.0 or Matrix section covers this; the whole platform is phone-first by design: OTP (BR-32), SMS, and farmer Aadhaar-linked KYC all hang off the mobile number) |
| **Status** | LOCKED |
| **Layer** | Server-side, `apps/api/src/modules/auth/`; `oauth_identities` has a database-level `UNIQUE (provider, provider_subject_id)` constraint, not just a service-side check |
| **Scope** | Track 1 (backend only; no farmer/customer app UI in this phase) |

**Rule.** Google/Facebook OAuth is an alternate login method for an already mobile-verified account, or a data-prefill convenience during first-time registration. It is NEVER a way to create or activate a TOHFA account without proving a real phone number via mobile+OTP. `POST /auth/oauth/{provider}` only ever does one of two things: (1) an OAuth identity already linked to a user logs that user in exactly like `/auth/login`, including the multi-role-selection behaviour; or (2) an unlinked identity gets back a `NOT_LINKED` profile and a short-lived, single-use, server-signed `linkToken` — never a token pair, never a created account. The client then completes the normal mobile+OTP challenge and passes `linkToken` to `POST /auth/otp/verify` to complete the link, atomically, in the same transaction as the OTP-driven user lookup/creation: an existing mobile number gets the identity linked to that account; a brand-new mobile number gets the account created (status goes straight to `ACTIVE`, since the OTP that proves the phone number just succeeded in the same call) and then linked. One provider identity (`provider`, `provider_subject_id`) maps to exactly one TOHFA account, enforced by a unique constraint, not only application logic; linking an identity already linked elsewhere is rejected rather than silently reassigned.

**Failure mode if unenforced.** Anyone with a Google or Facebook account could mint a TOHFA account and start transacting without ever proving a real Indian mobile number — breaking OTP-based order pickup, SMS notifications, and the KYC chain the farmer side depends on for Aadhaar-linked identity.

**Test contract.**
- `BR-39a` A verified Google/Facebook token whose identity is already linked → same response shape as `/auth/login` (token pair, or `requiresRoleSelection`); `last_login_at` updates.
- `BR-39b` A verified token whose identity is NOT linked → 200 `{ status: 'NOT_LINKED', profile: {...}, linkToken }`; no user row is created, no token pair is issued.
- `BR-39c` `POST /auth/otp/verify` with a valid `linkToken` for a mobile number with no existing account → creates the account AND links the identity, both inside one transaction.
- `BR-39d` `POST /auth/otp/verify` with a valid `linkToken` for a mobile number that already has an account → links the identity to that existing account; no duplicate account is created.
- `BR-39e` `POST /auth/me/oauth/link` against an identity already linked to a different account → 409, `code: OAUTH_IDENTITY_ALREADY_LINKED`.
- `BR-39f` An invalid, expired, or tampered provider token or `linkToken` → rejected with `code: OAUTH_TOKEN_INVALID` / `code: OAUTH_LINK_TOKEN_INVALID` respectively, never with a generic 401.

---

### BR-40 — Farm diary is own-data only
| | |
|---|---|
| **Source** | Matrix P8 (extends BR-36) |
| **Status** | DERIVED |
| **Layer** | Server-side, owner predicate injected in the data layer for FARMER principals on the farm diary endpoints |
| **Scope** | Track 1 |

**Rule.** A farmer's diary entries, and the fields (plot) and activity-category reference endpoints scoped to them, are filtered by `farmer_id`. There is no cross-farmer visibility in either direction: a farmer requesting another farmer's diary entry, field or diary-list/day/month view — whether by guessing an entry id, a farmer id, or a plot id that is not theirs — gets back an empty result set, not a 403. This is the same pattern as BR-36; a 403 would confirm that the row exists for a farmer other than the caller.

**Failure mode if unenforced.** Incrementing an id in the mobile app exposes another farmer's daily activity log — including what and how much they grow, and when — which is exactly the kind of horizontal privilege escalation BR-36 already exists to prevent.

**Test contract.**
- `BR-40a` FARMER A's diary-list/day/month endpoints never return an entry belonging to FARMER B, even when B's entry id, plot id, or farmer id is guessed or passed explicitly; the response is an empty list, not a 403 or 404 leaking existence.

---

### BR-41 — Farm diary is never customer-visible
| | |
|---|---|
| **Source** | Requirements v1.0 §2.3, FR-F08; Matrix P2 (extends BR-16) |
| **Status** | LOCKED |
| **Layer** | Server-side, rbac.json grants + catalog/order serializers for CUSTOMER-authenticated requests |
| **Scope** | Track 1 |

**Rule.** This extends BR-16 (farm-anonymity). No `farmer.diary.*` permission may ever grant the CUSTOMER role any scope — `docs/rbac.json` must show `"none"` for CUSTOMER on every diary permission, with no exception. No diary field (notes, photos, voice notes, activity type, category, sub-activity, or plot/field data, which is GPS-adjacent) may appear in any catalog, order or other customer-facing response. A produce photo carrying farm GPS in its EXIF data is the same breach as a diary photo — both are farm identity leaking into the customer surface. BR-272 implements the "voice notes" clause (private upload, no customer/warehouse-admin access, 15-minute signed URLs only).

**Failure mode if unenforced.** The farm diary is the single richest source of farm-identifying detail in the platform (what is planted where, and when); if it reaches a customer response even once, TOHFA's farm-anonymous aggregator position collapses exactly as BR-16 already warns.

**Test contract.**
- `BR-41a` A table-driven rbac test asserts every permission whose code starts with `farmer.diary.` has the `CUSTOMER` grant absent or `"none"` in `docs/rbac.json`.

---

### BR-42 — A diary entry requires a valid category/sub-activity pair, an active crop on the plot, and minutes > 0
| | |
|---|---|
| **Source** | Product decision, 2026-09-24 (Farm Diary Phase 1 spec — no Requirements v1.0 or Matrix section covers this; the farm diary is a from-scratch feature) |
| **Status** | LOCKED |
| **Layer** | Server-side, `apps/api/src/modules/farm-diary/` diary-entry-create path, validated against `diary_sub_activities` and `farm_crops` |
| **Scope** | Track 1 |

**Rule.** `POST` of a new diary entry MUST reject: (i) a `subActivityKey` that does not belong to the given `categoryKey`, per the `diary_sub_activities` reference table — a sub-activity is never valid under a category it was not seeded against; (ii) a `plotId` with no `farm_crops` row in status `GROWING` — a diary entry records activity against a crop that is actually growing, not a bare plot or a finished/planned one; (iii) a missing or non-positive `minutes` value — time spent is the one field every activity type shares, and it must be a real, positive duration.

**Failure mode if unenforced.** A mismatched category/sub-activity pair silently corrupts the activity taxonomy admins later report against; an entry logged against a plot with no active crop cannot be attributed to a harvest or a batch, breaking traceability; and a zero or missing `minutes` value makes labour-time reporting meaningless.

**Test contract.**
- `BR-42a` A `subActivityKey` that does not belong to the given `categoryKey` → 422, `code: DIARY_INVALID_SUB_ACTIVITY`.
- `BR-42b` A `plotId` with no `farm_crops` row in status `GROWING` → 422, `code: DIARY_NO_ACTIVE_CROP`.
- `BR-42c` A missing or non-positive `minutes` value → 422, `code: DIARY_MINUTES_REQUIRED`.

> **Note — BR-40/BR-41/BR-42 status (2026-09-24).** These three rules were drafted during initial Farm Diary API planning and are **provisional, not final-locked** — they're expected to be joined by further rules (edit/delete ownership, workforce/wage validation) as the feature's scope is confirmed with product, and may themselves be amended before ship. Treat their `Status` fields as current-best-draft, not sign-off.
>
> Separately: BR-42a's "seeded against" language assumes `diary_activity_categories`/`diary_sub_activities` are fixed reference data. They are not — this taxonomy is intended to be **admin-manageable** (CRUD via Admin Web, backed by its own permission and audit trail), not a one-time migration seed. BR-42a's validation must check the *current* contents of those tables at request time; the 12/43 rows already seeded are an initial default set, not the final or complete list, and admins may add, rename, or retire entries after launch.
>
> **Extended 2026-12-09 by BR-267 and BR-268.** Per-activity `activityFields` are shape-checked on create and edit per BR-267, while `BR-42c` (`minutes > 0` top-level) remains unchanged and required for every activity (owner decision D1). Activity dates in the future are rejected and `activityTime` (`HH:MM`) may be attached per BR-268.
>
> **Narrowed 2026-12-09 by BR-271.** Rule (ii) / `BR-42b` (a plot with a `GROWING` crop) now applies only to activities of a **CROP** category (`diary_activity_categories.applies_to = 'CROP'`). An activity of a **FARM** category (Maintenance, Livestock) is logged with no crop and an optional plot. Rules (i) and (iii) (`BR-42a`, `BR-42c`) apply to both kinds unchanged.
---

### BR-43 — Farm diary entries are editable and soft-deletable by their owning farmer only
| | |
|---|---|
| **Source** | Product decision, 2026-09-24 (Farm Diary Phase 1 spec — edit/delete ownership; extends BR-40) |
| **Status** | DRAFT |
| **Layer** | Server-side, `apps/api/src/modules/farm-diary/` PATCH/DELETE entry paths; owner filter (`diary_entries.farmer_id = scope.farmerId`) applied in the data layer |
| **Scope** | Track 1 |

**Rule.** A diary entry may be edited (`PATCH`) or deleted (`DELETE`) only by the farmer who owns it (`diary_entries.farmer_id = scope.farmerId`), with no time-window restriction. Delete is a soft delete — it sets `deleted_at` and never issues a SQL `DELETE`. A soft-deleted entry is excluded from every list, calendar and get response. An edit or delete attempt against an entry owned by a different farmer returns `NOT_FOUND`, never 403 — the same doctrine as BR-40, since a 403 would confirm that the entry exists for someone else.

**Failure mode if unenforced.** A farmer can rewrite or erase another farmer's activity log by guessing an entry id, and a hard delete destroys the traceability record a harvest or batch may later be attributed to.

**Test contract.**
- `BR-43a` A cross-farmer `PATCH` or `DELETE` of a diary entry → 404, `code: NOT_FOUND`, never 403.
- `BR-43b` `DELETE` sets `deleted_at`; the row is not physically removed, and it disappears from list, calendar and get responses.
- `BR-43c` `PATCH` succeeds regardless of how old the entry's `activity_on` is.

---

### BR-44 — Workforce entries require valid hours and a Money wage rate
| | |
|---|---|
| **Source** | Product decision, 2026-09-24 (Farm Diary Phase 1 spec — workforce/wage lines; root CLAUDE.md §2.2) |
| **Status** | DRAFT |
| **Layer** | Server-side, `apps/api/src/modules/farm-diary/` create/update entry paths; `diary_entry_workers` CHECK constraints as the database backstop |
| **Scope** | Track 1 |

**Rule.** Each worker on a diary entry needs `hoursWorked` greater than 0 and at most 24, and a `wageRatePaise` that is a positive integer number of paise (per root CLAUDE.md §2.2 — never a float). Total labour cost is always computed at read time (`SUM(hours_worked * wage_rate_paise)`), never stored. Updating an entry's workforce list fully replaces the set for that entry in one transaction (delete-then-insert), not a partial diff.

**Failure mode if unenforced.** A float wage rate drifts by fractions of a paisa across every labour-cost report; impossible hours (0, negative, or more than a day) make labour-time reporting meaningless; and a partial-diff update leaves orphaned worker rows for people the farmer removed, silently inflating labour cost.

**Test contract.**
- `BR-44a` A worker with `hoursWorked` ≤ 0 or > 24 → 422, `code: DIARY_WORKER_HOURS_INVALID`.
- `BR-44b` A worker with `wageRatePaise` ≤ 0 or non-integer → 422, `code: DIARY_WAGE_RATE_INVALID`.
- `BR-44c` Updating an entry's workers fully replaces the prior set; no orphaned rows remain for removed workers.

---

### BR-45 — Diary taxonomy is admin-managed, not fixed reference data
| | |
|---|---|
| **Source** | Product decision, 2026-09-24 (Farm Diary Phase 1 spec — see the note under BR-42) |
| **Status** | DRAFT |
| **Layer** | Server-side, `apps/api/src/modules/farm-diary/` admin taxonomy routes under `admin.diary_taxonomy.manage`; `audit_log` written in the same transaction |
| **Scope** | Track 1 |

**Rule.** `diary_activity_categories` and `diary_sub_activities` are managed at runtime by TOHFA_ADMIN/SUPER_ADMIN via dedicated admin endpoints, not fixed by seed alone. Deactivating sets `is_active = false` and never deletes the row: existing `diary_entries` referencing it stay valid, while `GET /farmers/me/diary/taxonomy` and BR-42a's create-time validation both exclude inactive rows. Every create, update or deactivate call is a mutating admin action and writes an `audit_log` row in the same transaction (root CLAUDE.md §6). FARMER and CUSTOMER get no access.

**Failure mode if unenforced.** A hard delete of a retired sub-activity either fails on the foreign key or orphans historical entries; a taxonomy change with no audit row leaves admins unable to explain why reports changed shape; and a farmer who can edit the taxonomy can corrupt the categories every other farmer's entries are filed under.

**Test contract.**
- `BR-45a` FARMER or CUSTOMER on any admin taxonomy endpoint → 403.
- `BR-45b` Deactivating a sub-activity that is in use does not fail or alter existing entries; it disappears from the farmer taxonomy fetch and is rejected by BR-42a for new entries.
- `BR-45c` Every admin taxonomy mutation writes exactly one `audit_log` row in the same transaction.

**Extended 2026-12-08 by BR-258.** `POST /admin/diary/activities` creates a category (or reuses one) and several sub-activities in one transaction, each optionally limited to crop types; it writes one BR-45 audit row per row it creates. **Extended again 2026-12-08:** `PATCH /admin/diary/sub-activities/{key}` and `POST /admin/diary/categories/{categoryKey}/sub-activities` accept `cropIds` to replace / set an activity's crop links (BR-258, items 5).

---

### BR-46 — A plot cannot have two crops simultaneously in status GROWING
| | |
|---|---|
| **Source** | Physical-reality constraint, product decision 2026-09-29 (Crops API spec) |
| **Status** | LOCKED |
| **Layer** | Database, `db/migrations/0023_crops_extra_fields.sql` (`uq_farm_crops_one_growing_per_plot`, a partial unique index on `farm_crops (plot_id) WHERE status = 'GROWING' AND deleted_at IS NULL`); translated to a domain error in `apps/api/src/modules/crops/crops.service.ts` |
| **Scope** | Track 1 |

**Rule.** A plot is one physical patch of ground: it cannot be growing two different crop plantings at the same time. New `farm_crops` rows are created in status `PLANNED`; any `PATCH /farmers/me/crops/{farmCropId}` that would move a row into status `GROWING` MUST fail when the plot already has another live (`deleted_at IS NULL`) row in status `GROWING`. This is not a business threshold requiring separate client confirmation — it is enforced directly, at the database level, so a race between two concurrent requests on the same plot cannot both win.

**Failure mode if unenforced.** Two "currently growing" plantings on the same plot make the produce calendar, expected-yield rollups and the farm diary's BR-42b active-crop lookup all ambiguous about which planting a given day's activity or harvest belongs to.

**Test contract.**
- `BR-46a` Transitioning a crop to `status: GROWING` via `PATCH` on a plot that already has a live `GROWING` crop → 409, `code: CROP_PLOT_ALREADY_GROWING`.
- `BR-46b` The same plot may have any number of `PLANNED`, `HARVESTED` or `FAILED` crops at once — only two simultaneous `GROWING` rows are rejected.
- `BR-46c` Ending the existing `GROWING` crop (moving it to `HARVESTED` or `FAILED`) before transitioning the new one into `GROWING` succeeds.

**Extended 2026-12-07 by BR-254.** A milestone update (`PATCH /farmers/me/crops/{farmCropId}/milestones/{id}`) can also move a crop into `GROWING`; it goes through the same index and the same 409 translation.

---

### BR-47 — An animal can exit the herd at most once
| | |
|---|---|
| **Source** | Physical-reality constraint, product decision 2026-09-29 (Livestock API spec) |
| **Status** | LOCKED |
| **Layer** | Database, `db/migrations/0024_livestock.sql` (`uq_livestock_lifecycle_events_one_per_animal`, a unique index on `livestock_lifecycle_events (animal_id)`); translated to a domain error in `apps/api/src/modules/livestock/livestock.service.ts` |
| **Scope** | Track 1 |

**Rule.** `livestock_lifecycle_events` (SOLD, TRANSFERRED, CULLED, DECEASED) records an animal permanently leaving the farmer's herd. An animal cannot leave twice: `POST /farmers/me/livestock/animals/{animalId}/lifecycle-events` MUST fail when the animal already has a lifecycle event recorded. Recording the (only) event and flipping `livestock_animals.lifecycle_status` to match happen in the same transaction, so a partially-applied exit is impossible (root CLAUDE.md's transaction doctrine).

**Failure mode if unenforced.** A second lifecycle event on an animal that already left (e.g. "sold" twice, once to two different buyers) corrupts the herd count, the organic-certification audit trail this data exists for, and `LivestockScreen`'s active list, which would show the animal both gone and still needing another exit recorded.

**Test contract.**
- `BR-47a` Recording a lifecycle event for an animal that already has one → 409, `code: LIVESTOCK_ALREADY_EXITED`.
- `BR-47b` Recording the (first) lifecycle event flips `livestock_animals.lifecycle_status` to match `eventType`, in the same transaction as the event insert.
- `BR-47c` An animal with a recorded lifecycle event is excluded from the default (active-only) `GET /farmers/me/livestock/animals` list.

---

### BR-40 — Soil parameter classification bands are server-configured, not client-literal
| | |
|---|---|
| **Source** | Requirements FR-F06 (soil diary); `db/migrations/0021_soil_management.sql` |
| **Status** | DERIVED |
| **Layer** | Server-side, one shared classification function reading band thresholds from `system_config`; every soil endpoint that returns a classified label (list, detail, tracker) calls that one function rather than computing its own |
| **Scope** | Track 1 |

**Rule.** A soil test reading (pH, organic carbon %, EC, TDS, nitrogen, phosphorus, potassium) is stored on `soil_test_records` as a plain number. Whenever an API response labels that number for a farmer — "Medium", "Acidic", "Good", and so on — the thresholds that produce the label MUST come from `system_config`, evaluated by exactly one shared server-side classification function. No mobile screen and no individual endpoint may hardcode or duplicate its own copy of the band boundaries. This is the same "no hard-coded thresholds" discipline `CLAUDE.md` §2.7 already requires of the Rs 10,000 cap and the 24-hour window, applied to the soil diary's numeric-to-label step. It governs classification only: turning a raw reading into a label. It does NOT reopen BR-38 — generating free-text advisory or recommendation content (e.g. "apply lime because pH is low") is exactly the automated-advice territory BR-38 blocks pending client resolution, and stays out of scope for this feature; BR-40 covers labelling a number, not advising on it.

**Failure mode if unenforced.** Two endpoints (say, the list view and the detail view) duplicate the pH band logic, drift apart after one is edited, and a farmer sees "Neutral" in one screen and "Acidic" in another for the same test record — and the band values become a code change requiring a deploy instead of a config edit when the agronomy team revises them.

**Test contract.**
- `BR-40a` Changing a `system_config` band value changes the label the API returns for an existing soil test record, with no deploy — asserted by reading a record before and after an in-place `system_config` update.
- `BR-40b` The same numeric reading produces the same label across every soil endpoint that returns one (list, detail, tracker), asserted by calling each with an identical reading and comparing labels.

---

### BR-41 — Workforce pay is computed, never stored; hours and rates are always valid Money
| | |
|---|---|
| **Source** | Product decision, 2026-09-29 (Farm Workforce backend, stage 1 of 3 — no Requirements v1.0 or Role & Feature Matrix section covers worker roster/attendance/payroll; the feature exists today only as six farmer-app mobile mockups). Follows from root `CLAUDE.md` §2.2 (money is never a float), BR-36 (own-data ownership) and BR-38 (no automated processes); see `db/migrations/0025_workforce.sql`. |
| **Status** | DERIVED |
| **Layer** | Server-side, one shared payroll-computation function reading raw `worker_attendance`/`worker_advances`/`worker_payouts` rows; database CHECK constraints on `workers.pay_rate_paise` and `worker_attendance.hours_worked` |
| **Scope** | Track 1 |

**Rule.** A worker's `pay_rate_paise` is a positive integer number of paise, never a float, per root `CLAUDE.md` §2.2 — the same "money is never a float" discipline every other TOHFA money field follows, applied to workforce pay. An attendance row's `hoursWorked`, when the worker was marked present, must fall in `(0, 24]`; zero, negative and unrealistic (>24h in a day) values are rejected by a database CHECK, not only a service-layer validation. Gross pay, advances deducted and net payable are never stored as columns on `workers`, `worker_attendance`, `worker_advances` or `worker_payouts` — every API response that surfaces a payroll figure (the workforce summary, the payroll summary, the crop-hours summary) computes it at read time from the raw attendance/advance/payout rows, through exactly one shared server-side function, the same "compute at read time, never store" pattern BR-40 already establishes for soil classification labels. Attendance and payout rows are exclusively farmer-initiated writes: no scheduled job marks a worker present, runs payroll, or otherwise creates a `worker_attendance` or `worker_payouts` row on a farmer's behalf, extending BR-38's no-automation boundary to this feature. A worker, attendance, advance or payout row that belongs to a farm the caller does not own 404s, never 403s, per BR-36.

**Failure mode if unenforced.** A float pay rate or a naive sum silently drifts a worker's net pay by paise that compound over a season (the same class of bug root `CLAUDE.md` §2.2 calls out for `0.1 + 0.2 !== 0.3`); a stored gross/net column drifts from the raw rows the moment one of them is edited or backfilled, so two screens showing "this worker's pay" disagree with each other and with the ledger a farmer would reconstruct by hand; and if a job were ever allowed to write attendance or run payroll, a farmer would see hours or payouts they never entered, with no human action to point to when they dispute it.

**Test contract.**
- `BR-41a` Creating a worker with a non-integer or non-positive `payRatePaise` is rejected; the database CHECK on `workers.pay_rate_paise` rejects a value that somehow bypasses service-layer validation.
- `BR-41b` An attendance upsert with `hoursWorked` equal to `0`, negative, or greater than `24` is rejected; `hoursWorked` of exactly `24` and any value just above `0` are accepted. The database CHECK on `worker_attendance.hours_worked` enforces this independent of the service layer.
- `BR-41c` The gross/net pay figures returned by the workforce summary, payroll summary and crop-hours summary endpoints for the same worker and period are identical, asserted by calling more than one of those endpoints and comparing; no `SELECT` in the codebase reads a stored gross/net column, because none exists.
- `BR-41d` No scheduled job in the job registry writes to `worker_attendance` or `worker_payouts` — both are reachable only through a farmer-initiated request, asserted the same way `BR-38b` asserts the job registry is limited to the three enforcement jobs.
- `BR-41e` Farmer A requests Farmer B's worker, attendance row, advance or payout by id (or lists them under Farmer B's farm id) → 404 with empty body, never 403, matching `BR-36a`.

---

### BR-52 — A disabled notification category suppresses push alerts for its mapped events
| | |
|---|---|
| **Source** | Farmer app design spec, Settings Landing (screen 73, `TOHFA_Screens_73-75_Settings_Spec.pdf`) — five independent notification category toggles; "Turning a notification category off stops push alerts for that category only — the underlying reminders, badges, and due-dates elsewhere in the app are untouched." Product decision 2026-10-05 for the event-to-category mapping |
| **Status** | DERIVED |
| **Layer** | Database, `db/migrations/0032_notification_preferences.sql` (sparse `notification_preferences`, no row = enabled); server-side gate on the PUSH branch of `handleDomainEvent` in `apps/api/src/modules/notifications/notifications.service.ts` (`EVENT_CATEGORY_MAP`); API `GET /notification-preferences`, `PATCH /notification-preferences/{category}` under `notification.own.view` |
| **Scope** | Track 1 |

**Rule.** Each user holds one preference per category — `WEATHER`, `FARM`, `MARKETING`, `PAYROLL`, `COMMUNITY` — defaulting to enabled; a category with no stored row is enabled. When a domain event is mapped to a category and that category is disabled for the event's recipient, `handleDomainEvent` MUST NOT create the PUSH `notifications` row for that event and MUST NOT enqueue its PUSH `notification-dispatch` job. The IN_APP row (which feeds the Notifications Center, its badges and unread count) and the SMS row are created exactly as they would be with the category enabled — the toggle stops push alerts only, as the spec's own copy promises. Mapped today: `counter_offer.received` and `counter_offer.expiring` → `MARKETING`; `payout.released` and `wallet.credited` → `PAYROLL`. Every event that is not mapped (farmer application status, `goods.received`, customer `order.*`) is always pushed and never consults preferences. `WEATHER`, `FARM` and `COMMUNITY` are stored and toggleable but have no producing events yet. A user reads and writes only their own preferences (the user id comes from the resolved scope, never the request). Turning a category off never alters the underlying listing, payout, reminder or due-date it would have announced.

**Failure mode if unenforced.** A farmer who switched Marketing updates off keeps getting counter-offer push alerts, so the toggle is a lie. Over-enforcing is a failure too: suppressing the IN_APP row would silently empty the Notifications Center and its badges for that category, contradicting the sheet's own copy.

**Test contract.**
- `BR-52a` `notification-preferences.test.ts` — `BR-52: disabling a category is persisted for the caller and reported by the dispatcher lookup`: after `updateMine` the lookup reports the category off for that user only, and `listMine` returns all five with that one disabled.
- `BR-52b` `notifications.test.ts` — `BR-52: a disabled MARKETING category skips only the PUSH row and dispatch for counter_offer.received; IN_APP and SMS are still created` and the `PAYROLL` / `payout.released` equivalent: the created rows are exactly IN_APP + SMS, and the only dispatch job enqueued is SMS.
- `BR-52c` `notifications.test.ts` — with the category enabled the same event creates IN_APP + PUSH + SMS and enqueues PUSH + SMS; a disabled category affects only its own user; an unmapped event is delivered even with all five categories disabled.
- `BR-52d` `notifications.test.ts` — Worker marks push notification SKIPPED when user has no device tokens registered instead of marking it DELIVERED.

---

### BR-48 — Certificate entry is strictly validated; `expiresOn` must lie within `cert_expiry_max_past_days` before and `cert_expiry_max_future_days` after today
| | |
|---|---|
| **Source** | User decision 2026-10-05 (farmer certificate form: expiry is required; an already-expired certificate may be recorded but "not very old, one year maximum"; an expiry at most 1.5 years ahead, raised to 2 years (730 days) by decision 2026-10-06; an OTHER certificate names its scheme). Decision 2026-10-06 (BR-48j: a certificate number already on record is a 422 on `body.certNumber` with one generic message, not a 409/500, and does not say who holds it). Follows from BR-01/BR-02, whose eligibility test reads these dates. |
| **Status** | DERIVED |
| **Layer** | Server-side, `POST /farmers/me/certifications` and the merged result of `PATCH /farmers/me/certifications/{id}` (BR-49c). Static checks in `certificationCreateSchema` (`apps/api/src/modules/certifications/certifications.schema.ts`); the checks that depend on today in `certificationDateErrors`; both combined by `validateCertificationInput`, called by `certificationsService.createCertification` / `updateMyCertification` before anything is written; the windows from `system_config.cert_expiry_max_past_days` / `cert_expiry_max_future_days` through `certificationsRepo.getCertExpiryMaxPastDays` / `getCertExpiryMaxFutureDays`. The database CHECKs `certifications_dates_chk` (`expires_on > issued_on`) and `certifications_custom_type_name_chk` (migration 0030, made strict by 0031) back the ordering and customTypeName checks. Rule 8 (BR-48j) is decided by the partial unique index `uq_certifications_number` itself: `certificationsService` translates its unique violation (23505 on that index only) into the field error, for the create and the PATCH write alike. |
| **Scope** | Track 1 |

**Rule.** `POST /farmers/me/certifications` (and `PATCH`, on the stored certificate with the patch applied) MUST refuse with 422 `VALIDATION_FAILED`, with a field-level entry in the Problem's `errors` map keyed `body.<field>` (`body.expiresOn`, `body.issuedOn`, `body.customTypeName`, ...), a certificate where:
1. `issuedOn` or `expiresOn` is missing, not a string, or not a real calendar date written exactly as `YYYY-MM-DD` — no time or offset; `2026-02-30`, `2027-02-29`, `2026-13-01` and year `0000` are rejected, a real leap day such as `2028-02-29` is accepted;
2. `expiresOn` is not strictly after `issuedOn` (equal is rejected, matching the database CHECK);
3. `issuedOn` is after today;
4. `expiresOn` is more than `cert_expiry_max_past_days` days before today. With the seeded value 365, an `expiresOn` of exactly 365 days before today is accepted and 366 days before today is rejected. An already-expired certificate inside the window is accepted — a farmer may record a lapsed certificate; it simply does not qualify (BR-01);
5. `certType` is not one of `PGS`, `NPOP`, `OTHER`, or `certNumber` / `issuingBody` is blank after trimming or longer than 80 / 160 characters (both are stored trimmed);
6. `expiresOn` is more than `cert_expiry_max_future_days` days after today. With the seeded value 730 (2 years), an `expiresOn` of exactly 730 days after today is accepted and 731 days after today is rejected, naming the latest allowed date;
7. `certType` is `OTHER` and `customTypeName` is missing or null, or `certType` is `PGS`/`NPOP` and `customTypeName` is any non-null value; or `customTypeName` is blank after trimming or longer than 80 characters (stored trimmed). Reported on `body.customTypeName`;
8. its `certType` + `certNumber` (after trimming) already belong to another live certificate — the same farmer's or any other farmer's (`uq_certifications_number`, `(cert_type, cert_number) WHERE deleted_at IS NULL`). Reported on `body.certNumber` with exactly one message, "This certificate number can't be used. Check the number and try again.", and `detail` "One or more fields are invalid." — identical whoever holds the number, and naming neither the number nor the holder, so the answer cannot be used to learn which farmer has which certificate. Nothing is written (the certificate's document row included). A PATCH that keeps the certificate's own number is not a duplicate; a number freed by a soft delete (BR-50) may be used again; the same number under another `certType` is not a duplicate. The index decides, not a read beforehand, so of two concurrent requests for one number one succeeds and the other gets this 422 — never a 409 or 500.

"Today" is the Asia/Kolkata calendar date. Both windows are business thresholds: they are read from `system_config` (`cert_expiry_max_past_days`, seeded 365, and `cert_expiry_max_future_days`, seeded 730, in `db/seed/001_reference.sql`) on every request and are never literals in the service; when a row is missing, or is not a non-negative integer, the repo falls back to 365 / 730. `GET /config/farmer` exposes them as `certExpiryMaxPastDays` and `certExpiryMaxFutureDays` so the farmer app can pre-check its form; the server check is the enforcement. Every failing field is reported at once, one message per field.

**customTypeName in the database.** Migration 0030 adds `certifications.custom_type_name` and the CHECK `certifications_custom_type_name_chk`: NULL for PGS/NPOP, and 1-80 characters after trimming when present. Migration 0031 tightens it to the whole rule, `(cert_type = 'OTHER') = (custom_type_name IS NOT NULL)` plus the 1-80 length, so an OTHER row without a name is refused by the database too, on INSERT and UPDATE (the listings BR-02i fixtures that inserted unnamed OTHER rows now name their scheme). Any OTHER row still without a name is backfilled with `'Other'` first; a PGS/NPOP row with a name, or a blank/over-long name, stops the migration with a count instead of being guessed at. Its Down restores 0030's weaker CHECK.

**Failure mode if unenforced.** An impossible date such as `2026-02-30` reached Postgres and came back as a 500 instead of a message the farmer could act on, and a certificate that lapsed years ago, or one "issued" next month, filled the admin verification queue and the farmer's expiry countdown with records nobody can or should verify. A certificate number already on record came back as a 500 (the unique violation unhandled), and a message saying "another farmer holds this number" would have let anyone probe which certificate numbers are registered.

**Test contract.** (`apps/api/src/modules/certifications/certifications.test.ts`; the clock is fixed at 2026-10-05 12:00 Asia/Kolkata unless noted)
- `BR-48a` An `expiresOn` of today, of exactly 365 days ago and of tomorrow is accepted; 366 days ago → 422 on `body.expiresOn`, naming the earliest allowed date, and nothing is written. Tests: `BR-48a: accepts an expiresOn of today`; `BR-48a: accepts an already-expired expiresOn exactly 365 days before today (2025-10-05)`; `BR-48a: rejects an expiresOn 366 days before today (2025-10-04) with 422 VALIDATION_FAILED on body.expiresOn, writing nothing`; `BR-48a: accepts an expiresOn of tomorrow`.
- `BR-48b` The window comes from `system_config`: with the value 30 the boundary moves to 30 days, and the same date is accepted under 365; against PostgreSQL the seeded row is 365, an edited value is followed, a missing row falls back to 365, and `GET /config/farmer` returns it. Tests: `BR-48b: the window is read from system_config (cert_expiry_max_past_days) — set to 30, the boundary moves to 30 days`; `BR-48b: getCertExpiryMaxPastDays reads the seeded system_config row (cert_expiry_max_past_days = 365)`; `BR-48b: getCertExpiryMaxPastDays follows an edited system_config value, and falls back to 365 when the key is absent`.
- `BR-48c` "Today" is Asia/Kolkata: at 00:30 IST, when the UTC date is still the day before, the window and the future-`issuedOn` check use the IST date. Test: `BR-48c: "today" is the Asia/Kolkata calendar date, not the UTC date`.
- `BR-48d` An `issuedOn` of tomorrow → 422 on `body.issuedOn` and nothing is written; today is accepted; both date errors are reported together. Tests: `BR-48d: rejects an issuedOn in the future (tomorrow) with 422 VALIDATION_FAILED on body.issuedOn, writing nothing`; `BR-48d: accepts an issuedOn of today`; `BR-48d: reports both fields when issuedOn is in the future and expiresOn is too old`.
- `BR-48e` Impossible calendar dates, date-times, other formats, empty or blank strings, non-strings and missing fields are rejected for both dates; real leap days are accepted; over HTTP the answer is 422 with `errors['body.expiresOn']`. Tests: `BR-48e: rejects impossible calendar dates`; `BR-48e: accepts real leap days (2028-02-29, 2000-02-29)`; `BR-48e: rejects date-times, other formats, empty strings and non-strings`; `BR-48e: issuedOn and expiresOn are both required`; `BR-48e: POST /v1/farmers/me/certifications answers an impossible date with 422 VALIDATION_FAILED and a field-level error on body.expiresOn`.
- `BR-48f` An `issuedOn` after, or equal to, `expiresOn` is rejected. Tests: `BR-48f: rejects an issuedOn after expiresOn, and one equal to it (the database requires expires_on > issued_on)`; `POST /v1/farmers/me/certifications rejects invalid date ordering (expiresOn <= issuedOn)`.
- `BR-48g` Blank or over-long `certNumber` / `issuingBody` and unknown `certType` values are rejected field by field; accepted values are trimmed. Tests: `BR-48g: certNumber and issuingBody are trimmed, must be non-empty, and are capped at 80 and 160 characters`; `BR-48g: rejects an unknown certType`; `BR-48g: POST /v1/farmers/me/certifications rejects an unknown certType and a blank certNumber field by field`.
- `BR-48h` An `expiresOn` exactly 730 days ahead (2028-10-04 on the fixed clock) is accepted; 731 days ahead and far in the future → 422 on `body.expiresOn` naming the latest allowed date, nothing written; with the config value 30 the boundary moves to 30 days; the boundary uses the Asia/Kolkata date; against PostgreSQL the seeded row is 730, an edited value is followed, an invalid or missing row falls back to 730; `GET /config/farmer` returns `certExpiryMaxFutureDays`. Tests: `BR-48h: accepts an expiresOn exactly 730 days after today (2028-10-04)`; `BR-48h: rejects an expiresOn 731 days after today (2028-10-05), and one far in the future, with 422 VALIDATION_FAILED on body.expiresOn, writing nothing`; `BR-48h: the future window is read from system_config (cert_expiry_max_future_days) — set to 30, the boundary moves to 30 days`; `BR-48h: "today" for the future window is the Asia/Kolkata date, not the UTC date`; `BR-48h: getCertExpiryMaxFutureDays reads the seeded system_config row (cert_expiry_max_future_days = 730)`; `BR-48h: getCertExpiryMaxFutureDays follows an edited system_config value, and falls back to 730 when the value is invalid or the key is absent`; `BR-48h: returns certExpiryWarningDays, certExpiryMaxPastDays and certExpiryMaxFutureDays from the repo (mocked, no database)`; `BR-48h: passes through whatever the repo returns, without hard-coding a value in the service`.
- `BR-48i` `OTHER` without `customTypeName` (omitted or null) and `PGS`/`NPOP` with one are rejected on `customTypeName` by the schema, the service and over HTTP; blank, whitespace-only and 81-character names are rejected, exactly 80 is accepted, names are trimmed; other field errors are still reported alongside; the response carries `customTypeName` (null for PGS); the database CHECK rejects a name on a PGS row and a blank or over-long name. Tests: `BR-48i: certType OTHER requires customTypeName — omitted or null is rejected on customTypeName`; `BR-48i: PGS or NPOP with a non-null customTypeName is rejected on customTypeName; null or omitted is accepted`; `BR-48i: customTypeName is trimmed and must be 1-80 characters after trimming`; `BR-48i: other fields are still reported alongside a customTypeName error`; `BR-48i: an OTHER certificate is created with its trimmed customTypeName; a PGS one returns customTypeName null`; `BR-48i: the service refuses an OTHER certificate without customTypeName, and a PGS one with it, on body.customTypeName, writing nothing`; `BR-48i: POST /v1/farmers/me/certifications answers OTHER without customTypeName, and PGS with one, with 422 on body.customTypeName`; `BR-48i (PostgreSQL): the custom_type_name CHECK rejects a name on a PGS row and a blank or over-long name on an OTHER row`; `BR-48i (PostgreSQL): since migration 0031 the CHECK also refuses an OTHER row without a name, on INSERT and on UPDATE — the database no longer relies on the API for that half`.
- `BR-48j` A `certType` + `certNumber` already on record → 422 on `body.certNumber` alone with the generic message, on POST and PATCH; for the farmer's own number (also padded with spaces) and another farmer's the visible error is identical and contains neither the number, the holder, the index name nor the database's text; nothing is written and no recompute or audit row follows; another index's violation or another error code is not disguised; PATCH keeping its own number, a number freed by a soft delete and the same number under another `certType` are accepted; two concurrent POSTs on separate connections give one 201 and one 422; over HTTP the 422 is `application/problem+json`, the same body for the holder and another farmer. Tests: `BR-48j: POST — a unique violation on uq_certifications_number is 422 VALIDATION_FAILED on body.certNumber alone, with the generic message, and no recompute follows`; `BR-48j: PATCH — the same violation while writing the edit is the same 422, and no recompute or audit row follows`; `BR-48j: nothing the client or a log sees names the number, a farmer, the index or what the database said`; `BR-48j: any other database error — another index's unique violation, or another error code — passes through untouched, not disguised as a certNumber error`; `BR-48j (PostgreSQL): recording a certType + certNumber the farmer already holds (also padded with spaces) is 422 on body.certNumber and writes nothing; the same number under another certType is not a duplicate`; `BR-48j (PostgreSQL): a number another farmer holds gets exactly the same 422 as the farmer's own duplicate — nothing in it says who holds it`; `BR-48j (PostgreSQL): a PATCH onto a number already on record — by certNumber, or by certType — is 422 on body.certNumber and leaves the certificate unchanged and VERIFIED; keeping its own number is never a conflict`; `BR-48j (PostgreSQL): a number freed by a soft delete is not a duplicate — another farmer may record it, and a PATCH may move onto it`; `BR-48j (PostgreSQL): two concurrent POSTs of one number on separate connections — the first commits, the second gets the 422 from the unique index, never a 500`; `BR-48j (PostgreSQL): over HTTP a duplicate number is 422 problem+json on body.certNumber, not 500 — the same body for the holder and for another farmer`.
- Farmer mobile mirror, pre-check only (`apps/mobile/src/roles/farmer/screens/certifications/certificationForm.ts`, tested in `apps/mobile/src/roles/farmer/tests/certification_form.test.ts`): the Add Certification form applies rules 1–5 before sending, with "today" in Asia/Kolkata and the window from `GET /config/farmer` `certExpiryMaxPastDays` (365 only when the endpoint cannot be read), reports every failing field at once, and shows a 422's `errors['body.<field>']` under the matching field — localized when re-checking with freshly fetched config reproduces the rule, otherwise the server's message. Tests: the names starting `BR-48` in that file.

---

### BR-49 — Editing a certificate sends it back for verification; the edited result is validated like a new one
| | |
|---|---|
| **Source** | User-agreed default, 2026-10-05 (farmer may edit a recorded certificate; what an admin verified must not silently change underneath the verification). Extends BR-02 (verification is manual) and BR-48. |
| **Status** | DERIVED |
| **Layer** | Server-side, `PATCH /farmers/me/certifications/{id}` (`certification.manage_own`, own scope). `certificationUpdateSchema` (field checks, at least one field); `certificationsService.updateMyCertification` (ownership, merged validation, no-op detection, reset, recompute, audit) in one transaction; `certificationsRepo.updateCertificationResetVerification`. |
| **Scope** | Track 1 |

**Rule.** A farmer may edit `certType`, `customTypeName`, `certNumber`, `issuingBody`, `issuedOn`, `expiresOn` and `documentUrl` of their own, not-deleted certificate.
1. The stored certificate with the patch applied MUST pass all of BR-48 (both expiry windows, issuedOn not in the future, ordering, customTypeName coupling), reported 422 `VALIDATION_FAILED` keyed `body.<field>` even for a field the patch did not send. Moving away from `OTHER` therefore needs `customTypeName: null`; moving to `OTHER` needs a name. An empty patch is 422 keyed `body`. `farmerId`, `verificationStatus` and other unknown keys are ignored.
2. Any change to one of those fields resets verification: a `VERIFIED` or `REJECTED` certificate becomes `UNVERIFIED` and `verified_by`, `verified_at`, `verification_notes` and `portal_checked_url` are cleared; an `UNVERIFIED` one stays `UNVERIFIED`. A new `documentUrl` records a new `farmer_documents` row and repoints the certificate (the old document is kept).
3. A patch whose values all equal the stored ones (after trimming) is a no-op: 200 with the certificate unchanged, verification kept, nothing written, no recompute, no audit row.
4. After a change the farmer's market block is recomputed in the same transaction (BR-01/BR-02), and one `certification.update` `audit_log` row records the before and after images, including the discarded verification (BR-35).
5. Another farmer's certificate, a soft-deleted one and an unknown id are 404 `NOT_FOUND`, never 403 (BR-36).

**Failure mode if unenforced.** A farmer gets a certificate verified, then edits its number, dates or document to something nobody checked, and keeps listing on the old verification — or edits a rejected certificate into an apparently clean one.

**Test contract.** (`apps/api/src/modules/certifications/certifications.test.ts`)
- `BR-49a` An edit of a VERIFIED, REJECTED or UNVERIFIED certificate leaves it UNVERIFIED with every verifier field cleared, for a change to each editable field; the market block is recomputed; against PostgreSQL the farmer's only verified PGS certificate, once edited, re-blocks the farmer. Tests: `BR-49a: editing the certNumber of a VERIFIED certificate makes it UNVERIFIED, clears verifiedBy/verifiedAt/verificationNotes/portalCheckedUrl, and recomputes the market block in the same transaction`; `BR-49a: editing a REJECTED certificate makes it UNVERIFIED and clears the rejection reason and verifier`; `BR-49a: editing an UNVERIFIED certificate applies the change and leaves it UNVERIFIED`; `BR-49a: a change to any one editable field (certType+customTypeName, customTypeName, certNumber, issuingBody, issuedOn, expiresOn, documentUrl) resets verification`; `BR-49a (PostgreSQL): editing the farmer's only verified PGS certificate resets it to UNVERIFIED, clears every verifier column, re-blocks the farmer and writes the audit rows, all in the caller's transaction`.
- `BR-49b` Re-sending the stored values keeps VERIFIED, writes nothing and does not recompute. Tests: `BR-49b: a PATCH whose values all equal the stored ones is a no-op — 200 with the certificate still VERIFIED, nothing written, no recompute, no audit row`; `BR-49b (PostgreSQL): a PATCH that changes nothing keeps the certificate VERIFIED and the farmer unblocked`.
- `BR-49c` The merged result is validated like POST. Tests: `BR-49c: the merged result is validated like POST — a new expiresOn on or before the stored issuedOn is 422 on body.expiresOn, nothing written`; `BR-49c: the merged result must respect both BR-48 windows and the issuedOn-not-in-future rule`; `BR-49c: changing certType from OTHER to PGS without clearing customTypeName is 422 on body.customTypeName; with customTypeName null it succeeds`; `BR-49c: changing certType to OTHER without a customTypeName is 422 on body.customTypeName; clearing the name of an OTHER certificate is too`.
- `BR-49d` Not-own, unknown and deleted ids are 404 and unchanged. Tests: `BR-49d: another farmer's certificate is 404 NOT_FOUND (never 403), and nothing is written`; `BR-49d: an unknown id and a soft-deleted certificate are 404 NOT_FOUND`; `BR-49d (PostgreSQL): another farmer's certificate and a soft-deleted one are 404 NOT_FOUND and stay unchanged`.
- `BR-49e` An edit writes one `certification.update` audit row with before/after verification state. Test: `BR-49e: an edit writes one certification.update audit row recording the verification state before and after`.
- `BR-49f` Request shape and wiring: empty body, stripped unknown keys, per-field checks, nullable customTypeName; 401 unauthenticated, 403 for roles without `certification.manage_own`, 422 for a malformed id. Tests: `BR-49f: an empty body is rejected (at least one field is required)`; `BR-49f: farmerId, verificationStatus and other unknown keys are stripped, never applied — a body of only those is empty`; `BR-49f: each field is validated like POST when present; customTypeName alone may be null (to clear it)`; `BR-49f/BR-50: an unauthenticated PATCH or DELETE is 401`; `BR-49f/BR-50: roles without certification.manage_own (SUPER_ADMIN, TOHFA_ADMIN, CUSTOMER) get 403 on PATCH and DELETE`; `BR-49f/BR-50: a malformed id is 422 on params.id for PATCH and DELETE`; `BR-49f: an empty PATCH body is 422 VALIDATION_FAILED keyed 'body'; a bad field is keyed body.<field>`; `BR-49 (PostgreSQL): PATCH documentUrl records a new farmer_documents CERTIFICATE row, points the certificate at it and returns it as documentUrl`.

---

### BR-50 — Deleting a certificate is a soft delete that removes it from every list and from eligibility
| | |
|---|---|
| **Source** | User-agreed default, 2026-10-05 (farmer may remove a certificate recorded by mistake). Same soft-delete doctrine as BR-43. |
| **Status** | DERIVED |
| **Layer** | Server-side, `DELETE /farmers/me/certifications/{id}` (`certification.manage_own`, own scope). `certificationsService.deleteMyCertification`, `certificationsRepo.softDeleteOwn`; every certification read, admin verify/unverify, `recomputeFarmerMarketBlock`, `listingsRepo.getListingCertEligibility` and the partial unique index `uq_certifications_number` filter `deleted_at IS NULL`. |
| **Scope** | Track 1 |

**Rule.** `DELETE` sets `deleted_at` on the caller's own live certificate and returns 204; the row and its `farmer_documents` document are kept, and no SQL `DELETE` is issued. A deleted certificate disappears from the farmer list, the admin list and detail, admin verify/unverify (404), the listing gate and the market-block recompute — which runs in the same transaction, so deleting the farmer's only qualifying certificate blocks them. The same `certType` + `certNumber` may then be recorded again. Another farmer's certificate, an already-deleted one and an unknown id are 404 `NOT_FOUND`, never 403 (BR-36). One `certification.delete` `audit_log` row records the deleted certificate (BR-35).

**Failure mode if unenforced.** A hard delete loses the record an admin verified against; a delete that leaves the certificate in eligibility lets a farmer keep listing on a certificate they withdrew; a unique index that counts deleted rows stops them re-entering it correctly.

**Test contract.** (`apps/api/src/modules/certifications/certifications.test.ts`)
- `BR-50a` Soft delete, recompute, audit; gone from lists, admin reads, eligibility; row and document kept. Tests: `BR-50a: DELETE soft-deletes the farmer's own certificate, recomputes the market block in the same transaction and writes a certification.delete audit row`; `BR-50a (PostgreSQL): DELETE keeps the row and its document (deleted_at set) but removes the certificate from the farmer list, admin list and detail, listing eligibility and the market block; verify then 404s`.
- `BR-50b` Not-own, unknown and already-deleted → 404. Tests: `BR-50b: another farmer's certificate, an unknown id and an already-deleted certificate are 404 NOT_FOUND, with no recompute`; `BR-50b (PostgreSQL): deleting the same certificate twice is 404 NOT_FOUND the second time`; `BR-49d (PostgreSQL): another farmer's certificate and a soft-deleted one are 404 NOT_FOUND and stay unchanged`.
- `BR-50c` Re-add after delete. Test: `BR-50c (PostgreSQL): after deleting a certificate the farmer can record the same certType and certNumber again`.
- `BR-50d` No admin action on a deleted certificate. Test: `BR-50d: an admin cannot verify or unverify a deleted certificate (404 NOT_FOUND)`.

---

### BR-51 — TOHFA staff may correct or remove any farmer's certificate, with the farmer's own edit and delete rules
| | |
|---|---|
| **Source** | Specification gap, decided 2026-10-06 (TOHFA staff need to correct or remove a farmer's certificate record entered by mistake). Neither Requirements Ch.6 nor the Role & Feature Matrix has a row for it; the grants are a conservative default recorded in `docs/rbac.json` `conflicts` ("Admin edit/delete of farmer certification records") and need client confirmation. Extends BR-49 and BR-50. |
| **Status** | DERIVED |
| **Layer** | Server-side, `PATCH /admin/certifications/{id}` and `DELETE /admin/certifications/{id}` (`certification.manage_any`: SUPER_ADMIN and TOHFA_ADMIN `all`, every other role `none`). `certificationsService.adminUpdateCertification` / `adminDeleteCertification`, which share BR-49's edit and BR-50's soft delete with the farmer paths (`editCertification`, `softDeleteCertification`), each in one transaction; the certificate is row-locked by `certificationsRepo.findByIdForUpdate`. |
| **Scope** | Track 1 |

**Rule.** An admin holding `certification.manage_any` may edit or soft-delete any farmer's live certificate.
1. The edit takes the farmer `PATCH`'s body (`CertificationUpdate`) and has every BR-49 effect: the merged result must pass all of BR-48 (422 keyed `body.<field>`, a number already on record is 422 on `body.certNumber` with the generic message), any real change resets verification to `UNVERIFIED` and clears `verified_by`, `verified_at`, `verification_notes` and `portal_checked_url` — an admin edit is never a verification — and a patch equal to the stored values is a no-op (nothing written, no recompute, no audit row).
2. The delete has every BR-50 effect: `deleted_at` is set, the row and its document are kept, and the certificate leaves the farmer list, admin list and detail, verify/unverify, listing eligibility and the market block; the number may be recorded again. 204.
3. The market block is recomputed in the same transaction for the farmer who OWNS the certificate, read from the stored row; a `farmerId` in the body is ignored (and stripped by the schema).
4. One `audit_log` row per change, in the same transaction, names the admin as actor and the acting role: `certification.admin_update` (before and after images, changed fields) or `certification.admin_delete` (before image) — separate action codes from the farmer's `certification.update` / `certification.delete`, so an admin correction is distinguishable in the trail (BR-35).
5. An unknown or deleted id is 404 `NOT_FOUND`. Without `certification.manage_any` (FARMER_ADMIN, MAIN_WH_ADMIN, SUB_WH_ADMIN, FARMER, CUSTOMER) the paths answer 403; a farmer still reaches only their own certificates through `/farmers/me/certifications` (BR-36, BR-49d, BR-50b).

**Failure mode if unenforced.** Staff fix a typo in a farmer's verified certificate and it stays VERIFIED although nobody checked the new value, or the fix leaves the farmer's market block computed from the old data; an admin edit that recomputes the wrong farmer (the admin, or a farmer named in the body) unblocks someone without a valid certificate; a correction that leaves no audit row cannot be told apart from the farmer's own edit.

**Test contract.** (`apps/api/src/modules/certifications/certifications.test.ts`; the clock is fixed at 2026-10-05 12:00 Asia/Kolkata for the unit tests)
- `BR-51a` Edit: reset to UNVERIFIED with every verifier field cleared; the owner's block recomputed (with the admin as actor), never the admin's or one named in the body; merged validation and duplicate number as on the farmer path. Tests: `BR-51a: an admin edit of any farmer's VERIFIED certificate makes it UNVERIFIED, clears every verifier field and recomputes the OWNER's market block, in the same transaction`; `BR-51a: the owner comes from the stored certificate, never the request — a farmerId in the patch is ignored`; `BR-51a: the merged result is validated exactly like a farmer's edit (BR-48, BR-49c) — both expiry windows, issuedOn in the future, date order and the customTypeName coupling are 422 keyed body.<field>, nothing written`; `BR-51a: moving the certificate onto a number already on record is 422 on body.certNumber with the generic message — no recompute, no audit row`; `BR-51a (PostgreSQL): an admin edit of a farmer's only verified PGS certificate resets it to UNVERIFIED, re-blocks that farmer — the owner — and writes one certification.admin_update row naming the admin, all in the caller's transaction`; `BR-51a (PostgreSQL): an admin edit onto a certificate number already on record is 422 on body.certNumber and leaves the certificate unchanged and VERIFIED, with no audit row`.
- `BR-51b` No-op edit. Test: `BR-51b: an admin PATCH whose values all equal the stored ones is a no-op — still VERIFIED, nothing written, no recompute, no audit row`.
- `BR-51c` Soft delete. Tests: `BR-51c: an admin delete soft-deletes any farmer's certificate, recomputes the OWNER's market block in the same transaction, and the certificate leaves every list`; `BR-51c (PostgreSQL): an admin delete keeps the row but takes the certificate out of the farmer list, the admin list and detail, listing eligibility and the owner's market block, with one certification.admin_delete row naming the admin`.
- `BR-51d` 404s, and the farmer paths still stop at their own certificates. Tests: `BR-51d: an unknown id and a soft-deleted certificate are 404 NOT_FOUND for admin PATCH and DELETE, and nothing is written`; `BR-51d: a farmer's own PATCH and DELETE still cannot reach another farmer's certificate — only the admin paths can`; `BR-51d (PostgreSQL): an unknown id and a soft-deleted certificate are 404 NOT_FOUND for admin PATCH and DELETE and stay unchanged`.
- `BR-51e` Audit. Test: `BR-51e: an admin edit writes one certification.admin_update row and an admin delete one certification.admin_delete row — the admin as actor, the certificate as entity, before/after images in the certification.update shape`.
- `BR-51f` Wiring: 401 unauthenticated; 403 for every role without `certification.manage_any`; 422 for a malformed id, an empty body and a bad field; end to end over HTTP. Tests: `BR-51f: an unauthenticated admin PATCH or DELETE is 401`; `BR-51f: roles without certification.manage_any (FARMER_ADMIN, MAIN_WH_ADMIN, SUB_WH_ADMIN, FARMER, CUSTOMER) get 403 on admin PATCH and DELETE — a farmer cannot reach the admin paths`; `BR-51f: for SUPER_ADMIN and TOHFA_ADMIN a malformed id is 422 on params.id, an empty PATCH body is 422 keyed 'body' and a bad field is keyed body.<field> — the farmer PATCH's request schema`; `BR-51 (PostgreSQL): over HTTP a TOHFA_ADMIN token edits a farmer's verified certificate (200, UNVERIFIED, owner re-blocked) and a SUPER_ADMIN token deletes it (204); afterwards both are 404 and the farmer's own list is empty`. Grants: `certification.manage_any` rows in `apps/api/src/rbac/rbac.test.ts` (SUPER_ADMIN/TOHFA_ADMIN `all`, the other five roles `none`).

---

### BR-53 — Farmer bank accounts and UPI payout destinations are own-data, masked, and server-validated; verification cannot be self-asserted
| | |
|---|---|
| **Source** | Owner brief 2026-10-08; mobile payment screens `BankAccountScreen.tsx`, `UpiIdScreen.tsx`; table `farmer_bank_accounts` (`db/migrations/0007_money.sql`, `0033_farmer_bank_accounts_branch.sql`); module `apps/api/src/modules/farmer-bank-accounts/` |
| **Status** | DERIVED |
| **Layer** | Server-side, `GET/POST/PATCH/DELETE /farmers/me/bank-accounts`, `POST /farmers/me/bank-accounts/{id}/default`, `GET/PUT/DELETE /farmers/me/upi`; `farmer.bank_account.manage_own` (FARMER = own); `farmer_bank_accounts` table + partial index `uq_farmer_bank_accounts_default` |
| **Scope** | Track 1 |

**Rule.** A farmer manages payout destinations under `/farmers/me/bank-accounts` and `/farmers/me/upi`.
1. **Masked responses:** The full account number is NEVER returned in any API response body (only `accountNumberLast4`, 4 digits, exactly as Aadhaar under BR-33b). Only the last 4 digits are kept at all, and NO account-number token is stored: `account_number_token` is written NULL. The `0007_money.sql` table comment about an opaque provider token describes a future integration. Until then these accounts are display-only and cannot be used as a payout destination. Payout tokenisation or encrypted storage of the full number is an OPEN OWNER DECISION.
2. **Server-side IFSC & Account format:** IFSC code must match `^[A-Z]{4}0[A-Z0-9]{6}$`; it is case-insensitive on input and stored uppercase. Account number must be 9–18 digits. UPI ID must be a valid VPA (`^[a-zA-Z0-9.\-_]{2,256}@[a-zA-Z]{2,64}$`).
3. **No self-asserted verification:** When created or edited by the farmer, `isVerified` is always false; verification status can be modified only by an admin action.
4. **Single primary destination:** Exactly one default destination per farmer (`is_default = true`, enforced by partial unique index `uq_farmer_bank_accounts_default`). Setting a destination as default clears default from any existing active destination of that farmer. The first destination of either kind becomes the default; an omitted `isDefault` on a UPI update keeps the existing flag; deleting the default promotes the newest remaining active destination; and a delete is refused with 409 `INVALID_STATE_TRANSITION` while a payout in `REQUESTED`, `PENDING_APPROVAL`, `APPROVED` or `PROCESSING` references the destination. A UPI id is a destination separate from bank accounts: a UPI id on a bank endpoint is 404 and a bank account on a UPI endpoint is 404.
5. **Soft delete only:** Deleting a bank account or UPI destination sets `deleted_at = now()`; rows are never hard-deleted, so settled payouts keep their destination. Deletion is refused with 409 while an unsettled payout references it (item 4).
6. **Audit logging:** Creating, updating, setting default, or soft-deleting writes an `audit_log` row in the same transaction.

**Failure mode if unenforced.** Account number exposure leaks sensitive financial data; farmers self-verifying invalid IFSC or accounts creates payout failures during bank transfers; multiple default accounts cause ambiguous automated payout dispatching.

**Test contract.** (`apps/api/src/modules/farmer-bank-accounts/farmer-bank-accounts.test.ts`)
- `BR-53a` API returns only `accountNumberLast4`, never the raw account number.
- `BR-53b` Invalid IFSC format or account number length is rejected with 422 `VALIDATION_FAILED`.
- `BR-53c` Farmer cannot self-assert `isVerified: true` on create or update; it is always false.
- `BR-53d` Setting an account as default unsets default on the farmer's previous account.
- `BR-53e` A destination is soft-deleted, never hard-deleted; refused with 409 `INVALID_STATE_TRANSITION` while an unsettled payout references it (bank and UPI).
- `BR-53f` Cross-farmer access returns 404 (BR-36).
- `BR-53g` Mutations write `audit_log` rows with actor and masked before/after images (BR-35).
- `BR-53h` UPI is separate from bank accounts: a UPI id on a bank route (and the reverse) is 404; the UPI holder name is the farmer's real name (422 when the farmer has none) and no bank name is fabricated.
- `BR-53i` Default semantics: first destination becomes default, omitted `isDefault` on UPI keeps the flag, deleting the default promotes the newest remaining destination, every mutation takes the per-farmer lock first, and concurrent creates with `isDefault: true` never fail (never 500) and leave exactly one default.

---

### BR-54 — Profile Documents are own-data only with masked Aadhaar and short-lived signed read URLs
| | |
|---|---|
| **Source** | Owner brief 2026-10-08; mobile `ProfileScreen.tsx` documents modal; module `apps/api/src/modules/farmer-documents/` (reads `farmer_documents` and the farmer application) |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/farmer-documents/` |
| **Scope** | Track 1 (farmer-facing read-only) |

**Rule.** A farmer may inspect their uploaded registration and profile documents (Aadhaar Card, Land Patta / FMB Map, PGS Scope Certificate, Soil & Water Health Card) via `GET /farmers/me/documents`.
1. **Own data only:** Authenticated FARMER can only see documents from their own farmer profile and application (BR-36).
2. **Aadhaar privacy:** The full Aadhaar number is NEVER exposed in the API response. Only the last 4 digits (`documentNumberLast4`) may be returned.
3. **Signed read URLs:** Any document file URL is returned as a short-lived (15-minute) signed read URL, generated server-side. Only files recorded against the farmer's own application or their own `farmer_documents` rows are signed; any other URL (another farmer's key, an external URL, a `/storage/` path on another host) yields `readUrl` null (`BR-54g`).
4. **EXIF/GPS stripping:** Any image uploads follow BR-16 privacy sanitization.
5. **Read-only endpoint:** `GET /farmers/me/documents` has no mutating verb, so a "mutations are rejected" clause is not applicable and has no test; uploading or replacing documents is outside this endpoint (BR-33).
6. **Status is evidence-based:** A document is `VERIFIED` only when a verified record exists for that file; an application or KYC status alone never makes a document verified. File names are real stored values or null, never invented (`BR-54f`).

**Known limitations (not defects of this rule).** The soil-card slot is not yet uploadable, so it is always `ACTION_NEEDED`. Since 2026-11-25 approval copies the step-4 uploads into `farmer_documents` with their review state (BR-219), so a farmer approved after that date sees Aadhaar and patta as `VERIFIED`; a farmer approved earlier still has no such rows and keeps seeing `UPLOADED` (no backfill was run).

**Failure mode if unenforced.** Leaking full Aadhaar numbers violates Indian privacy regulations; long-lived public file URLs allow unauthorized access to sensitive KYC land and identity documents.

**Test contract.** (`apps/api/src/modules/farmer-documents/farmer-documents.test.ts`)
- `BR-54a` `GET /farmers/me/documents` returns documents with docType, displayName, uploadStatus, and signed readUrl.
- `BR-54b` Aadhaar number is never returned in full; only `documentNumberLast4` (4 digits) is visible.
- `BR-54c` Signed read URL expires in short duration and includes signed/expiry token; the stored URL is never returned.
- `BR-54d` A user without a farmer profile gets 404 `NOT_FOUND`; each farmer only ever sees their own documents (BR-36).
- `BR-54e` Non-farmer roles cannot access `GET /farmers/me/documents` (403 FORBIDDEN; no token 401).
- `BR-54f` A document is `VERIFIED` only when a verified record exists for the file; file names are never invented.
- `BR-54g` Only files recorded against the farmer's own application or `farmer_documents` rows are signed; unrecognised URLs give `readUrl` null.

---

### BR-55 — Tree and perennial plantings are own-data, positive-count validated, and audit-logged
| | |
|---|---|
| **Source** | Owner brief 2026-10-08; mobile `AddPlantingScreen.tsx`, `EditPlantingScreen.tsx`, `TreesListScreen.tsx`; table `tree_plantings` (`db/migrations/0034_tree_plantings.sql`); module `apps/api/src/modules/tree-plantings/` |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/tree-plantings/`; `tree_plantings` table (`0034_tree_plantings.sql`) |
| **Scope** | Track 1 (farmer-facing CRUD) |

**Rule.** A farmer manages tree and perennial plantings under `/farmers/me/tree-plantings`.
1. **Positive count:** `treeCount` must be an integer greater than 0 (`BR-55a`).
2. **Planting date validation:** `plantedOn` must be a real calendar date (2026-02-30 is 422) and not after today in Asia/Kolkata (`BR-55b`).
3. **Own data only:** Authenticated farmer can only list, view, create, update, or delete plantings belonging to their own farmer profile. Attempting to access another farmer's planting returns 404 (BR-36, `BR-55c`).
4. **Soft delete:** Deleting a tree planting sets `deleted_at = now()`. Soft-deleted plantings are excluded from lists and queries (`BR-55d`).
5. **Audit logging & Row locking:** Creating, updating, or deleting a tree planting locks the farmer row and writes an append-only `audit_log` row (BR-35, `BR-55e`).
6. **Farm and plot ownership:** The `farmId` and `plotId` given on create or update must belong to the caller, and the plot must belong to the given farm; otherwise 404 `NOT_FOUND`, never 403 (`BR-55f`).
7. **Stable pagination:** The list uses cursor pagination that never skips or repeats rows: the cursor carries the microsecond timestamp with an id tie-break, and a cursor this endpoint did not issue is 422 (`BR-55g`).
8. **Idempotent create (optional key):** `POST /farmers/me/tree-plantings` honours an optional `Idempotency-Key` through the shared `idempotency_keys` store (`apps/api/src/http/idempotency.ts`). A replay of the same key and body returns the original 201 body and writes no second planting or audit row; the same key with a different body is 409 `IDEMPOTENCY_KEY_REUSED`; a key over 255 characters is 422. No key (or a blank one) keeps the old behaviour, so existing clients are unaffected. The farmer app's AddPlanting screen sends one key per logical submit (`BR-55h`). **Default chosen, owner may revise** (owner said "proceed" without detail, 2026-11): the key is optional rather than required because this is not a money-moving write (CLAUDE.md 2.4 mandates it only there) and making it required would break older app builds.

**Failure mode if unenforced.** Zero or negative tree counts corrupt agroforestry metrics and tree cover reporting; future dates create inconsistent plantation timelines; cross-farmer access leaks confidential land usage.

**Test contract.** (`apps/api/src/modules/tree-plantings/tree-plantings.test.ts`)
- `BR-55a` Rejects `treeCount <= 0` or non-integer with 422 `VALIDATION_FAILED`.
- `BR-55b` Rejects a non-calendar `plantedOn` or one after today (Asia/Kolkata) with 422 `VALIDATION_FAILED`; today and the past are accepted.
- `BR-55c` Cross-farmer access returns 404 `NOT_FOUND` (BR-36).
- `BR-55d` Soft-delete sets `deleted_at` and removes record from list and get queries.
- `BR-55e` Mutations lock the farmer row and write audit log records (BR-35).
- `BR-55f` A farm or plot that is not the caller's, or a plot that is not on the given farm, is 404 on create and update.
- `BR-55g` Cursor pagination never skips or repeats rows, including rows created within the same millisecond.
- `BR-55h` A replayed `Idempotency-Key` creates one planting and one audit row and returns the original body; the same key with a different body is 409 `IDEMPOTENCY_KEY_REUSED`; no key or a blank key creates a row per call; the route passes the header through. Mobile: AddPlanting sends a key that is stable across a retry of the same submit (`apps/mobile/src/roles/farmer/tests/tree_plantings.test.ts`).

---

### BR-56 — Crop input applications are own-data, positive-quantity validated, and track nutrient contribution
| | |
|---|---|
| **Source** | Owner brief 2026-10-08; mobile `AddInputAppliedScreen.tsx`, `CropInputsAppliedScreen.tsx`, `CropNPKContributionScreen.tsx`; table `crop_inputs` (`db/migrations/0035_crop_inputs.sql`); module `apps/api/src/modules/crop-inputs/` |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/crop-inputs/`; `crop_inputs` table |
| **Scope** | Track 1 (farmer-facing CRUD) |

**Rule.** A farmer records and tracks agricultural inputs (fertilizer, manure, bio-inputs, pesticides) applied to specific crops under `/farmers/me/crops/:farmCropId/inputs`.
1. **Positive quantity:** `quantity` must be greater than 0 (`BR-56a`), and `quantity` and `costInr` above 99,999,999.99 are 422 at the schema, never a 500 from the database.
2. **Application date validation:** `appliedOn` must be a real calendar date and cannot be in the future relative to today in Asia/Kolkata (`BR-56b`).
3. **Nutrient range validation:** `nitrogenPct`, `phosphorusPct`, and `potassiumPct` (NPK), if provided, must each be between 0 and 100 inclusive, and N+P+K must not exceed 100 (`BR-56c`).
4. **Own data only:** Authenticated farmer can only list, view, create, update, or delete inputs for crops they own. Attempting to access inputs of another farmer's crop returns 404 (BR-36, `BR-56d`).
5. **Soft delete:** Deleting a crop input sets `deleted_at = now()`. Soft-deleted inputs are excluded from lists, gets, and NPK calculations (`BR-56e`).
6. **Nutrient contribution calculation:** `GET /farmers/me/crops/:farmCropId/npk-contribution` computes cumulative N, P, and K nutrient mass (in kg) applied to that crop across all active inputs (`BR-56f`). The cost is a decimal string with at most 2 decimals (never a JSON number) and `totalCostInr` is an exact 2dp sum computed in integer paise. The unit-to-kg conversions (BAG = 50, ML and GRAM = 0.001, LITRE = 1, OTHER = 1, TONNE = 1000) are UNAPPROVED DEFAULTS pending an owner decision.
7. **Audit logging & Row locking:** Creating, updating, or deleting a crop input locks the farmer row and writes an append-only `audit_log` row (BR-35, `BR-56g`).
8. **Farm-wide list:** `GET /farmers/me/crop-inputs` returns the caller's own inputs across every own crop, including HARVESTED and FAILED ones (crop status is not a filter; inputs on soft-deleted crops, plots or farms are excluded as on the per-crop routes), each with `cropName` and `plotName`. Ordered newest `appliedOn` first, ties by `createdAt` then `id` (descending), with a keyset cursor on that tuple so pages never skip or repeat a row. Optional `inputType` and inclusive `from`/`to` (on `appliedOn`; `from > to` is 422). The farmer comes only from the token: a `farmerId` parameter is 422, and a farmer with no rows gets an empty page, never 403/404 (`BR-56h`).
9. **Idempotent create (optional key):** `POST /farmers/me/crops/:farmCropId/inputs` honours an optional `Idempotency-Key` exactly as BR-55 item 8 does for plantings: a replay of the same key, crop and body returns the original 201 body with no second row or audit entry; the same key with a different body or crop is 409 `IDEMPOTENCY_KEY_REUSED`; no key keeps the old behaviour (`BR-56i`). **Default chosen, owner may revise:** optional, not required, for the same reason as BR-55h.
10. **FERTIGATION type:** `inputType` includes `FERTIGATION` (migration `0085_crop_input_fertigation_details.sql` widens the CHECK). The farmer app's AddInputApplied screen sends it for its "Fertigation" choice (previously sent as `OTHER`). LogFertigation is unchanged on purpose: it never sent `OTHER`; it sends each catalogue product's material type (MANURE, BIO_INPUT, FERTILIZER), which the NPK screen relies on, and replacing that with FERTIGATION would discard it. Rows logged as fertigation before 0085 were stored as `OTHER` and are **not** rewritten (an OTHER row cannot be told from a genuine "other" input); OTHER remains valid and readable (`BR-56j`). **Default chosen, owner may revise:** no back-fill of legacy OTHER rows; a down-migration folds FERTIGATION back into OTHER.
11. **Purpose, target pest, applied-by:** `purpose` (max 100), `targetPest` (max 200) and `appliedBy` (max 200) are optional, trimmed, nullable free-text fields stored on `crop_inputs` (0085), returned on every crop-input response, and clearable with `null` on PATCH (`BR-56k`). **Default chosen, owner may revise:** all three are free text. The app sends stable option codes (e.g. `PEST_CONTROL`, `APHIDS`) for its pick-lists, labelled through i18n (en + ta), and the farmer's own words otherwise; `appliedBy` is free text, not a reference to a farm-worker row, and the app no longer offers invented worker names.
12. **Edit and delete from history:** the farmer app reaches PATCH and DELETE `/farmers/me/crops/:farmCropId/inputs/:id` from the input history list (an edit screen that reuses the AddInputApplied form, and a delete behind a confirmation). Server rules are unchanged: BR-56b/c/d/e/g apply (`BR-56l`, mobile only).

**Failure mode if unenforced.** Negative or zero quantities corrupt farm input expense accounting; future application dates misrepresent cultivation timelines; invalid NPK percentages corrupt nutrient balance analytics; cross-farmer access leaks agronomic practices.

**Test contract.** (`apps/api/src/modules/crop-inputs/crop-inputs.test.ts`)
- `BR-56a` Rejects `quantity <= 0`, and a quantity above the column limit, with 422 `VALIDATION_FAILED`.
- `BR-56b` Rejects `appliedOn` in the future relative to Asia/Kolkata, or a non-calendar date, with 422 `VALIDATION_FAILED`.
- `BR-56c` Rejects NPK percentages out of 0-100 range, or N+P+K above 100 (on create and update), with 422 `VALIDATION_FAILED`.
- `BR-56d` Cross-farmer access returns 404 `NOT_FOUND` on every operation (BR-36).
- `BR-56e` Soft-delete sets `deleted_at` and removes record from lists and GET endpoints.
- `BR-56f` Accurately computes cumulative NPK nutrient contribution; `totalCostInr` is summed in integer paise with no drift; a cost is a 2dp decimal string, never a JSON number.
- `BR-56g` Mutations lock farmer row and write audit logs (BR-35).
- `BR-56h` The farm-wide list returns only the caller's rows (another farmer's never appear), includes inputs on HARVESTED crops, is newest-`appliedOn`-first and pages stably by cursor, honours `inputType`/`from`/`to`, returns an empty page for a farmer with no inputs, and is 401 without a token / 403 for every non-farmer role.
- `BR-56i` A replayed `Idempotency-Key` creates one row and one audit entry and returns the original; the same key with a different body or crop is 409 `IDEMPOTENCY_KEY_REUSED`; no key or a blank key creates a row per call; keys are per acting user; a key over 255 characters is 422; the route passes the header through.
- `BR-56j` `FERTIGATION` is accepted on create, update and the farm-wide `inputType` filter, and round-trips through the column; `OTHER` is still accepted. Mobile: AddInputApplied sends `FERTIGATION` for a fertigation; history shows FERTIGATION and legacy OTHER rows alike.
- `BR-56k` `purpose`, `targetPest`, `appliedBy` are stored on create, read back as null when absent, cleared by PATCH null, trimmed and length-capped. Mobile: AddInputApplied sends them and history shows them.
- `BR-56l` (mobile) The edit screen loads an input, PATCHes it, and delete asks for confirmation before calling DELETE; both refresh the history list.

---

### BR-57 — Crop growth milestones are template-driven, strictly sequenced, and progression-tracked
| | |
|---|---|
| **Source** | Owner brief 2026-10-08; mobile `CropMilestonesScreen.tsx`; tables `farm_crop_milestones`, `crop_milestone_templates` (`db/migrations/0036_crop_milestones.sql`, `0041_crop_milestone_template_unique.sql`); module `apps/api/src/modules/crop-milestones/` |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/crop-milestones/`; `farm_crop_milestones` table |
| **Scope** | Track 1 (farmer-facing CRUD) |

**Rule.** A farmer tracks phenological growth stages and milestone progress on an active crop under `/farmers/me/crops/:farmCropId/milestones`.
1. **Completion date validation (57a):** `completedOn` is rejected when it is in the future relative to today in Asia/Kolkata, regardless of status; `completedOn` and `targetDate` must be real calendar dates (2026-02-30 is 422).
2. **Template-driven auto-initialization (57b):** If a crop has no initialized milestones, accessing the endpoint auto-populates standard stages from `crop_milestone_templates`, initializing progress to 0%. Crop-specific templates win over universal ones: a crop with its own templates gets only those, and universal templates are the fallback. The database allows one universal template per `stage_code`.
3. **Valid lifecycle transitions (57c):** Milestone status moves between `PENDING`, `COMPLETED`, and `SKIPPED`. Marking `COMPLETED` records the completion date and updates overall crop progress; only `COMPLETED` counts toward progress.
4. **Own data only (57d):** Authenticated farmer can only view, initialize, or update milestones on crops they own. Attempting to access another farmer's crop returns 404 on list, initialize and update (BR-36).
5. **Audit logging & row locking (57e):** Initializing or updating a milestone locks the farmer row and writes an append-only `audit_log` row (BR-35). The auto-initialising GET takes the owner lock and writes one audit row only when rows were inserted (a repeat GET writes none). Explicit initialize answers 201 when it inserted rows and 200 otherwise (no audit row then). The audit image is masked: crop and stage codes only.

**Open items awaiting an owner decision (not stated by this rule).** (i) Whether `completedOn` should be accepted only with status `COMPLETED`, whether it must not precede the planting date, and whether it should be cleared on `COMPLETED` -> `PENDING` (the code currently does none of these; this rule is silent). (ii) The seeded template content (six universal stages at 7/30/50/75/90/105 days) is not the client's per-crop map.

**Failure mode if unenforced.** Future completion dates invalidate agronomic reporting; missing milestones leave crop progress unquantified; cross-farmer access leaks confidential crop monitoring data.

**Test contract.** (`apps/api/src/modules/crop-milestones/crop-milestones.test.ts`)
- `BR-57a` Rejects `completedOn` in the future relative to Asia/Kolkata, and non-calendar `completedOn` / `targetDate`, with 422 `VALIDATION_FAILED`.
- `BR-57b` Auto-initializes milestones from templates with 0% progress on first list; crop-specific templates win over universal ones; one universal template per `stage_code` (database).
- `BR-57c` Marking milestone as `COMPLETED` updates progress percentage and completion date; moves between `PENDING`, `COMPLETED` and `SKIPPED`, only `COMPLETED` counts toward progress.
- `BR-57d` Cross-farmer access returns 404 `NOT_FOUND` on list, initialize and update (BR-36).
- `BR-57e` Mutations lock farmer row and write audit log records (BR-35); the auto-initialising GET writes one masked audit row when it inserts and none on a repeat; explicit initialize reports created (201) only when rows were inserted.

**Extended 2026-12-07 by BR-254.** Completing or reverting a crop's first or last milestone now moves the crop's status (`PLANNED` -> `GROWING` -> `HARVESTED`), in the milestone update's transaction; the list and update responses carry `cropStatus`.

---

### BR-58 — Tohfa Calendar aggregates multi-domain schedules and platform notices within bounded date ranges
| | |
|---|---|
| **Source** | Owner brief 2026-10-08; mobile `TohfaCalendarScreen.tsx`; table `platform_events` (`db/migrations/0037_platform_events.sql`), range cap config (`db/migrations/0040_calendar_range_config.sql`); module `apps/api/src/modules/calendar/` |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/calendar/`; `platform_events` table |
| **Scope** | Track 1 (farmer-facing read aggregator + admin platform events) |

**Rule.** A farmer accesses a consolidated calendar of scheduled events, compliance expiries, and agricultural activities via `GET /farmers/me/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD`.
1. **Bounded date range:** `from` and `to` query parameters are required, real calendar dates (`YYYY-MM-DD`), with `from <= to`, and the span cannot exceed `system_config.calendar_max_range_days` (seeded 366, read at request time). The 422 names `query.to` (`BR-58a`). Platform-event `eventDate` is a real calendar date too (`BR-58h`).
2. **Multi-domain aggregation:** Consolidates scheduled audits (from `audits`), certificate expiries (from `certifications`), expected crop harvests (from `farm_crops`), and published platform notices (from `platform_events`) into a unified chronological timeline (`BR-58b`). A certificate of type `OTHER` is titled with its custom type name. Audit days are Asia/Kolkata calendar days (`BR-58f`).
3. **Own data & Target audience scoping:** Farmer receives operational records belonging exclusively to their own farmer profile (BR-36), and platform events targeted to `ALL` or `FARMER`. Other farmers' rows, `CUSTOMER`-audience events, unpublished events and deleted events never appear (`BR-58c`).
4. **Platform event lifecycle:** Admins manage platform events (workshops, trainings, community meets) with audit logging on all mutations (BR-35) and soft deletion (`deleted_at = now()`) (`BR-58d`, `BR-58e`). Event times are `HH:MM` (24h) and the end must be later than the start, including when an update moves only one of them (`BR-58h`). `GET /admin/platform-events` is paged (default page 1, 20 per page, max 100) and reports the total of live rows (`BR-58i`).

**Open owner items.** Events carry no `source` field (the client cannot tell an audit from a certificate expiry except by type), and the English titles ("Farm Audit (Q.. FY ..)", "Certificate Expiry: ..", "Expected Harvest: ..") are built in the service rather than the i18n catalogue.

**Failure mode if unenforced.** Unbounded queries cause heavy multi-table scans; cross-farmer leak reveals scheduled compliance audit dates and crop harvest timelines.

**Test contract.** (`apps/api/src/modules/calendar/calendar.test.ts`)
- `BR-58a` Rejects `from > to`, impossible or non-ISO dates, and a span over `calendar_max_range_days` (default 366; boundary follows `system_config`) with 422 `VALIDATION_FAILED` on `query.to`.
- `BR-58b` Aggregates multi-domain events chronologically; a type `OTHER` certificate carries its custom type name.
- `BR-58c` Strictly scopes farmer calendar events to caller farmer profile (BR-36); `CUSTOMER`-audience, unpublished and deleted platform events never reach the farmer calendar.
- `BR-58d` Non-farmer roles cannot access farmer calendar (403 FORBIDDEN).
- `BR-58e` Admin platform event mutations write audit logs and soft delete (BR-35).
- `BR-58f` Audit days are Asia/Kolkata calendar days (20:00 UTC on the 9th is the 10th).
- `BR-58h` Platform event dates are real calendar dates; times are `HH:MM` 24h with end later than start, also when an update moves only `endTime`.
- `BR-58i` `GET /admin/platform-events` is paged (default 1/20, max 100), in a stable order, and reports the total of live rows.

**See also BR-290 (2026-12-10).** The farmer app's TOHFA Calendar screen adds a crop-by-crop month view computed on the phone from the crop master and the farmer's own plantings; this endpoint and its platform events are unchanged.

---

### BR-59 — Learning Hub delivers curated agricultural knowledge and lightweight community participation
| | |
|---|---|
| **Source** | Owner brief 2026-10-08; mobile `LearningHubScreen.tsx`, `ContentDetailScreen.tsx`, `GroupsScreen.tsx`, `GroupDetailScreen.tsx`; tables `learning_*` (`db/migrations/0038_learning_hub.sql`); module `apps/api/src/modules/learning-hub/` |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/learning-hub/`; `learning_*` tables |
| **Scope** | Track 1 (farmer-facing read + enroll/membership, admin content CRUD) |

**Rule.** A farmer browses published articles, videos, training workshops, and community groups. Farmers can enroll/unenroll in trainings and join/leave community groups.
1. **Public/Farmer Content Browsing:** Published articles, videos, and trainings are accessible to all authenticated farmers with optional language filter (`en` / `ta`) and pagination (`BR-59a`). The article list returns the snippet, never the full content (`BR-59f`). Unpublished articles and trainings are invisible to farmers: 404 on a direct read or enrolment, absent from lists (`BR-59k`, `BR-59b`).
2. **Training Capacity & Enrollment:** Farmers can enroll in published training sessions. If training has a capacity limit, enrollments cannot exceed capacity (409 `TRAINING_FULL`), including under concurrent enrolments for the last seat: exactly one succeeds, the other is 409, never 500 (`BR-59g`). Farmers can cancel their enrollment (`BR-59b`). An admin cannot lower the capacity below the enrolled count: 409 `CONFLICT` (equal is allowed) (`BR-59h`).
3. **Community Group Membership:** Farmers can join and leave community groups. Duplicate membership requests are idempotent (`BR-59c`). Replayed enrol, join, unenrol and leave are idempotent: they return the existing state and are not audited again (`BR-59i`). No in-app chat or messaging in v1.
4. **Admin Content Management:** Only authorized administrators (`SUPER_ADMIN`, `TOHFA_ADMIN`, via `learning.admin.manage`) can create, update, or remove articles, videos, trainings, and community groups, with full audit logging (BR-35) (`BR-59d`). Authorization of the admin routes is covered by `apps/api/src/rbac/rbac.test.ts`.
5. **Participation is farmer-only:** A non-farmer actor cannot enrol in a training or join a group (403) (`BR-59e`).
6. **Request validation:** `videoUrl` must be `https`, `trainingDate` a real calendar date, and free-text fields are length-bounded; violations are 422 (`BR-59j`).
7. **Admin Content Reads:** Administrators (`SUPER_ADMIN`, `TOHFA_ADMIN`, via `learning.admin.manage`) can list and inspect all articles, videos, trainings, and community groups, including unpublished content (`BR-59l`). Unknown IDs return 404 `NOT_FOUND` (`BR-59m`). The admin article, video and training lists support optional `language`, `isPublished` (`true`/`false`/absent=both) and `q` (case-insensitive title substring with escaped wildcards); the admin group list supports `category`, `q` (case-insensitive name substring with escaped wildcards) and sorting (`members`/`name`), and has no `language` or `isPublished` filter (`BR-59n`).
8. **Farmer Group Detail & Search:** Authenticated farmers can read single group details with `isJoined` status without leaking other farmers' identities (`BR-59o`). The farmer group list supports optional `q` substring search by name (`BR-59p`).
9. **Crop tagging of content (`BR-59r`):** An article and a video may each be associated with zero or more crops from the crop taxonomy (`crop_master`), stored in the join tables `learning_article_crops` / `learning_video_crops` (`0190_learning_content_crops.sql`). The admin create and update bodies accept `cropIds` (an array of `crop_master` uuids, at most 100); every article and video read returns `crops`, an array of `{ id, name, nameTa }` ordered by crop name. **Replace-in-full contract:** on update, omitting `cropIds` leaves the existing tags unchanged and sending `[]` clears them — the same `!== undefined` contract every other optional field in this module's PATCH bodies follows. Duplicate ids in one request collapse to one tag. A `cropIds` entry that is not a live `crop_master` row (unknown id, or `deleted_at IS NOT NULL`) rejects the whole request with 422 `VALIDATION_FAILED` naming the offending ids; it is never silently dropped. `is_active = false` is NOT a rejection reason: a deactivated crop is still a real taxonomy row. A crop soft-deleted *after* it was tagged disappears from the `crops` read while its join row survives, so un-deleting the crop restores the chip. Tagging requires only `learning.admin.manage` — it is a write to learning content, not to the taxonomy — although the admin UI's crop picker is fed by `GET /admin/crop-master`, which is gated by `admin.crop_taxonomy.manage`; both are granted to `SUPER_ADMIN` and `TOHFA_ADMIN` today, so no role can currently tag without being able to browse.
10. **Communities as group containers (`BR-59s`):** Communities organize related learning groups in a WhatsApp-style container hierarchy (`0191_communities.sql`, `apps/api/src/modules/communities/`). A group belongs to at most one community or may stand alone (`learning_groups.community_id IS NULL`). Community members are derived dynamically through membership in constituent learning groups (`learning_group_memberships`). Managing and moderating communities is gated by `community.group.moderate` (SUPER_ADMIN, TOHFA_ADMIN, FARMER_ADMIN: `all`). Mutating operations (`POST`, `PATCH`, `POST /archive`) write audit logs with actor identity and diff. Deleting a community sets `learning_groups.community_id` to NULL (`ON DELETE SET NULL`), preserving groups and their memberships intact. Existing admin group endpoints accept an optional `communityId` filter and parameter on create/update.
11. **Content review workflow (`BR-59t`):** Review state and published state are two independent axes (`0192_content_review.sql`). An admin creating content can submit it to the Super Admin for review via `POST /admin/learning/{type}/{id}/submit-review` (`learning.admin.manage`), transitioning `review_status` to `PENDING_REVIEW` and recording `submitted_for_review_at`. The Super Admin records a review decision via `POST /admin/learning/{type}/{id}/review` gated by `learning.content.review` (SUPER_ADMIN only), recording status (`APPROVED` or `REJECTED`), optional `note`, `reviewed_by` actor UUID, and `reviewed_at`. Review state applies across learning content types (articles, videos, trainings, groups). Crucially, **review state and published state are independent**: content can be published immediately without waiting for review; content can be published and pending review at the same time; publishing is never blocked by review state; and rejecting content does NOT unpublish it (`is_published` remains untouched). Resubmitting after rejection is allowed and moves status back to `PENDING_REVIEW`. All mutating review actions write `audit_log` rows within the transaction. All admin reads return review metadata (`reviewStatus`, `submittedForReviewAt`, `reviewedBy`, `reviewedAt`, `reviewNote`), and admin list endpoints accept an optional `reviewStatus` filter (`NOT_SUBMITTED`, `PENDING_REVIEW`, `APPROVED`, `REJECTED`).
12. **Questions & Answers (Q&A Chat) (`BR-59u`):** Discussions attached to knowledge content (articles, videos, trainings, groups) and/or communities (`0193_qa_chat.sql`, `apps/api/src/modules/qa-chat/`).
    - **Anyone can answer (Owner decision 2026-11-24):** Farmers and administrators can participate in discussions. Gated by `farmer.learning.qa_participate` (FARMER: own, FARMER_ADMIN: own, SUPER_ADMIN: all, TOHFA_ADMIN: all).
    - **Authorship and Ownership:** When a user creates a question or answer, `author_user_id` is derived from the authenticated session. Users may only edit or delete their own questions and answers (enforced server-side via resolved scope). Editing another user's post returns 403 `FORBIDDEN`.
    - **Anonymity (BR-16):** Q&A posts returned to farmers or administrators expose only `id`, `displayName` (user's `full_name`), and `role` (`FARMER` or `ADMIN`). Farm names, plot locations, GPS coordinates, village, and financial data are never included in Q&A responses. Customers have no access (`CUSTOMER: none`).
    - **Moderation:** Gated by `community.group.moderate` (SUPER_ADMIN, TOHFA_ADMIN: `all`, FARMER_ADMIN: `all`). Moderators can block or unblock any question or answer (`is_blocked: true/false`, recording `blocked_by`, `blocked_at`, and `block_reason`), and can soft-delete any question or answer (`deleted_at = now()`).
    - **Reader Visibility of Moderated Content:** When a question or answer is blocked (`is_blocked = true`), regular farmers receive a masked placeholder content (`"[This message has been blocked by a moderator]"`) while maintaining thread continuity, whereas moderators can view the original text, block reason, and moderator identity. Soft-deleted posts (`deleted_at IS NOT NULL`) are omitted from all normal reader lists.
    - **Audit Logging:** All admin moderation actions (blocking, unblocking, deleting posts) write an `audit_log` row inside the transaction with actor identity, action type, and diff.

**Open owner items.** Admin deletes are hard deletes; enrolment in a training whose date has passed is not refused.

**Failure mode if unenforced.** Overbooking beyond field workshop capacity; unauthenticated or cross-tenant modification of educational materials.

**Test contract.** (`apps/api/src/modules/learning-hub/learning-hub.test.ts`, `learning-hub.admin-read.test.ts`)
- `BR-59a` Allows farmers to view published articles, videos, trainings, and groups with language filtering.
- `BR-59b` Enforces training capacity limits and handles enrollment/unenrollment; enrolling in an unpublished or unknown training is 404.
- `BR-59c` Allows joining and leaving community groups.
- `BR-59d` Admin content mutations write audit logs (admin-route RBAC is covered by `rbac.test.ts`).
- `BR-59e` A non-farmer actor cannot enrol in trainings or join groups (403).
- `BR-59f` The article list returns the snippet and never the full content.
- `BR-59g` Two farmers racing for the last seat: exactly one 200, the other 409 `TRAINING_FULL`, never a 500.
- `BR-59h` Lowering capacity below the enrolled count is 409 `CONFLICT`; equal is allowed.
- `BR-59i` Replayed enrol, join, unenrol and leave return the existing state and write no extra audit row (also on a FULL training).
- `BR-59j` Non-https `videoUrl`, non-calendar `trainingDate` and over-long free text are 422 on create and update.
- `BR-59k` Unpublished articles and trainings are invisible to farmers (404 / absent) through the real SQL.
- `BR-59l` Admin article, video, training and group lists include unpublished content; isPublished filter selects true or false; total equals the filtered count.
- `BR-59m` Admin detail reads return full content (including unpublished); unknown id returns 404 NOT_FOUND.
- `BR-59n` Admin search parameter q matches case-insensitively and treats % and _ literally; a q of 81 characters is 422; groups sort=members orders by memberCount desc; sort=name orders alphabetically.
- `BR-59o` A farmer reads one group with isJoined true after joining and false after leaving; unknown id is 404 NOT_FOUND; response contains no farmer id or member identity.
- `BR-59p` Farmer group list filter q searches case-insensitively by name with wildcards escaped; without q list is unchanged.
- `BR-59q` Group archival & safe deletion: `POST /admin/learning/groups/{id}/archive` sets archivedAt; `DELETE` is allowed only for groups with 0 members, returning 409 CONFLICT if members exist.
- `BR-59r` Crop tagging (`apps/api/src/modules/learning-hub/learning-hub.test.ts` for the mocked-repo contract, `learning-hub.crops.sql.test.ts` for the real SQL): an article or video created with `cropIds` returns the matching `crops` chips (id, name, nameTa) ordered by name, on every read path (detail, farmer list, admin list); omitting `cropIds` on update leaves the tags untouched, a new array replaces them in full, `[]` clears them; an unknown or soft-deleted crop id is 422 `VALIDATION_FAILED` naming it and the whole request rolls back (title unchanged, tags unchanged); the same crop twice is stored once; a crop soft-deleted after tagging drops out of `crops` while its join row survives; deleting the content cascades its tags away and leaves the crop; hard-deleting a crop that content still points at is refused by the FK.
- `BR-59s` Communities backend container (`apps/api/src/modules/communities/communities.test.ts`): WhatsApp-style container hierarchy (`0191_communities.sql`); groups belong to at most one community with nullable `learning_groups.community_id`; `ON DELETE SET NULL` preserves groups on community deletion; members are derived via `learning_group_memberships`; admin management is gated by `community.group.moderate`; mutating operations write audit logs; `GET /admin/learning/groups` supports `communityId` filter; group create/update accepts `communityId`.
- `BR-59t` Content review workflow (`apps/api/src/modules/learning-hub/learning-hub.test.ts`): Review state and published state are independent; content can be published and pending review simultaneously; submit-review transitions to PENDING_REVIEW; review decision approves or rejects with optional note and records reviewer; rejecting published content does not change isPublished; content can be resubmitted after rejection; submitting requires learning.admin.manage; reviewing requires learning.content.review (Super Admin); admin lists filter by reviewStatus; audit logs are written on submit and review.
- `BR-59u` Questions & Answers Q&A chat (`apps/api/src/modules/qa-chat/qa-chat.test.ts`): Anyone can answer; farmers can ask questions and reply; author derives from scope; farmers can edit/delete own posts; farmers cannot edit/delete other users' posts (403); moderation requires community.group.moderate; blocking masks content for regular readers; soft-deleted posts are hidden; moderation writes audit logs; author details protect farm anonymity per BR-16.

---

### BR-60 — Support tickets enforce strictly scoped lifecycles, immutable message threads, and state transition integrity
| | |
|---|---|
| **Source** | Owner brief 2026-10-08; mobile `AboutSupportScreen.tsx`; tables `farmer_support_tickets`, `support_ticket_messages`, `support_ticket_status_history` (`db/migrations/0039_support_tickets.sql`; the original `support_tickets` table from `0008_platform.sql` remains for customer order issues and is untouched); module `apps/api/src/modules/support-tickets/` |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/support-tickets/`; `farmer_support_tickets`, `support_ticket_messages`, `support_ticket_status_history` (`0039_support_tickets.sql`); `farmer.support_ticket.manage_own` (FARMER = own), `support.ticket.manage_any` (SUPER_ADMIN, TOHFA_ADMIN = all) |
| **Scope** | Track 1 (farmer-facing tickets + admin triage & lifecycle) |

**Rule.** Farmers raise support inquiries categorized under generic account, payment, listing, or app topics.
1. **Creation & Scoping:** A farmer creates support tickets scoped exclusively to their own farmer profile (BR-36). Cross-farmer access returns 404 `NOT_FOUND` (`BR-60a`).
2. **Lifecycle & State Machine:** The transition matrix AS SHIPPED (`LEGAL_TRANSITIONS` in `support-tickets.service.ts`) is `OPEN` -> `IN_PROGRESS`, `CLOSED`; `IN_PROGRESS` -> `RESOLVED`, `CLOSED`, `OPEN`; `RESOLVED` -> `CLOSED`, `IN_PROGRESS`; `CLOSED` -> nothing. Any other transition, including one to the ticket's current status, rejects with 409 `INVALID_STATE_TRANSITION` (`BR-60b`). This matrix allows `OPEN` -> `CLOSED`, `IN_PROGRESS` -> `OPEN` and `RESOLVED` -> `IN_PROGRESS`, which differs from the original brief (`OPEN` -> `IN_PROGRESS` -> `RESOLVED` -> `CLOSED`) and awaits an owner decision. Creation is recorded in `support_ticket_status_history` as NULL -> `OPEN`; `resolved_at` is stamped on entering `RESOLVED`, cleared on leaving it, and kept when a `RESOLVED` ticket is closed.
3. **Closing Tickets:** A farmer may close their own ticket from any non-closed state. Once `CLOSED`, a ticket is in a terminal state and cannot transition further; two parallel closes are serialised (one 200, one 409, never 500) (`BR-60c`).
4. **Append-Only Messages:** Messages posted to tickets are append-only (`app_make_append_only`), as is the status history. No messages may be posted to a `CLOSED` ticket (409 `INVALID_STATE_TRANSITION`), including a message that was waiting on the row lock while the ticket closed. A new message bumps the ticket's `updated_at` (`BR-60d`).
5. **Admin Management & Audit:** Administrators (`SUPER_ADMIN`, `TOHFA_ADMIN`) list, assign, reply to, and change status on any ticket with full audit logging (BR-35) (`BR-60e`). An assignee must be an active admin holding `support.ticket.manage_any` (else 422); assignment on a `CLOSED` ticket is 409 and on a missing ticket 404 (`BR-60h`).
6. **Triage fields (60f):** A farmer cannot set `priority`; the farmer create body is strict, so extra fields are 422, and a created ticket is `NORMAL`.
7. **Staff anonymity (60g):** The farmer view hides staff identity: message senders appear only as `SUPPORT` or `FARMER`, and no assignee id or sender user id is returned. Admin responses keep the full fields.
8. **Audit content (60i):** Audit images hold ids, statuses and lengths, never ticket or message text.
9. **Free-text limits (60j):** Description, message, reason and category code have maximum lengths; over-length input is 422.

**Open owner items.** `attachmentUrl` is a free string (it should reference an upload from the upload service); whether a farmer may reply on a `RESOLVED` ticket; the older permissions `support.ticket.create_own`, `support.ticket.view_all` and `support.ticket.respond` are unused by this module.

**Failure mode if unenforced.** Leaked support tickets expose farmer financial/compliance disputes; illegal status mutations allow ghost replies on closed cases; message modifications falsify support dispute audit trails.

**Test contract.** (`apps/api/src/modules/support-tickets/support-tickets.test.ts`)
- `BR-60` (database-gated) Migration 0039 created the farmer ticket tables, sequence and triggers and left the 0008 `support_tickets` table alone.
- `BR-60a` Scopes farmer tickets to own profile; returns 404 for cross-farmer ticket access.
- `BR-60b` Enforces the ticket lifecycle state machine as shipped and rejects illegal transitions, including a transition to the current status (and `CLOSED` -> `CLOSED`), with 409 INVALID_STATE_TRANSITION and no history row; creation is history NULL -> `OPEN`; `resolved_at` is cleared on leaving `RESOLVED` and kept on closing.
- `BR-60c` Permits farmers to close their own tickets; prevents mutations once closed; parallel closes are serialised.
- `BR-60d` Enforces append-only message thread and status history, blocks replies on closed tickets (also when racing a close), and a message bumps `updated_at` for farmer and admin replies, with a stable thread order.
- `BR-60e` Admin mutations record audit log entries and track status history.
- `BR-60f` A farmer cannot set triage priority at creation (strict body, 422); a created ticket is `NORMAL`.
- `BR-60g` Farmer responses hide staff identity (`SUPPORT` / `FARMER` sender labels, no assignee or sender ids); admin responses keep the full fields.
- `BR-60h` Assignee must be an active admin holding `support.ticket.manage_any` (farmer, disabled admin, unknown id: 422); a closed ticket is 409 and a missing ticket 404, without touching the ticket.
- `BR-60i` Audit rows carry ids, statuses and lengths, never ticket or message text.
- `BR-60j` Maximum lengths on description, message, reason and category code (422).

---

### BR-61 — A return can only be approved after inspection, and refunded at most once
| | |
|---|---|
| **Source** | Requirements v1.0 §6.3 `Process returns (RMA)`; Role & Feature Matrix §6 (approve refund, wallet refund, bank refund split); Module 10 "Returns & Issues" prototype (Return Requests, RMA Detail, Inspect Returned Product, Approve/Reject, Refund Status, Return History) |
| **Status** | DERIVED |
| **Layer** | Server-side state machine on `return_requests.status`; `rma.refund.approve` / `rma.refund.wallet_process` / `rma.refund.bank_process` in `docs/rbac.json` gate the transitions; the refund endpoints additionally require an `Idempotency-Key` header (root CLAUDE.md §2.4) |
| **Scope** | Track 1 |

**Rule.** A return request moves through a fixed lifecycle: `PENDING` (filed against one or more `order_items`) → `INSPECTED` (condition, accepted and damaged quantity recorded per item) → `APPROVED` (which also marks the returned `order_items` as `RETURNED`) → exactly one of `REFUNDED` (instant wallet credit via `wallet.move`, `type: 'ORDER_REFUND'`) or `REFUND_PENDING_BANK` (a manual 2-4 day hand-off to SA/TA — `rma.refund.bank_process` grants `none` to MAIN_WH_ADMIN/SUB_WH_ADMIN, per the codebase default recorded for open contradiction #7 "Bank refunds for MW/SW" below; status there is still `requires client confirmation`, so this is the implemented default, not a closed question). A return may be `REJECTED` from `PENDING` or `INSPECTED` instead. `POST .../approve` requires the current status to be exactly `INSPECTED`; both refund endpoints require it to be exactly `APPROVED`. Once a return leaves `APPROVED` there is no path back into it, so "refunded at most once" holds by construction rather than by a flag. Replaying a refund call with the same `Idempotency-Key` (or a different one, after a client retry) must return the same result, never a second wallet credit.

**Failure mode if unenforced.** A return approved without inspection pays out on a claim nobody verified; a refund endpoint callable twice (or callable on a `PENDING`/`REJECTED` return) double-credits the customer's wallet or creates two conflicting manual bank-refund records for one return.

**Test contract.**
- `BR-61a` `POST .../approve` on a return that is not `INSPECTED` → 409, `code: INVALID_STATE_TRANSITION`.
- `BR-61b` `POST .../refund/wallet` on a return that is not `APPROVED` → 409, `code: INVALID_STATE_TRANSITION`; no `wallet_transactions` row is written.
- `BR-61c` `POST .../refund/bank` on a return that is not `APPROVED` → 409, `code: INVALID_STATE_TRANSITION`.
- `BR-61d` An `APPROVED` return refunded via wallet moves to `REFUNDED` and credits the wallet exactly once; replaying the call — with the same or a different `Idempotency-Key` — returns the same wallet transaction id and does not credit a second time.
- `BR-61e` A return already `REFUNDED` (or routed to `REFUND_PENDING_BANK`) cannot also be refunded through the other channel.

---

### BR-62 — A warehouse expense is recorded once, for the caller's own warehouse, and audited
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Module 11 Warehouse Finance backend slice, design prototype; tables and seed `db/migrations/0047_expense_finance.sql`; module `apps/api/src/modules/finance/`; `docs/openapi.yaml` expense endpoints |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/finance/` (service + repo, one transaction); `finance.expense.log` in `docs/rbac.json`; warehouse predicate from `apps/api/src/rbac/warehouseScope.ts`; `POST` requires an `Idempotency-Key` header (root CLAUDE.md §2.4) |
| **Scope** | Track 1 |

**Rule.** A warehouse expense is recorded with status `RECORDED`, by the caller, for the caller's own warehouse.
1. **Warehouse:** A Sub Warehouse Admin may not record for another warehouse (404, BR-30). An actor not assigned to a warehouse must name an existing active one (422).
2. **Idempotency:** `POST` requires an `Idempotency-Key`. A replay of the same request returns the original row (200) with no second row and no second audit row. The same key with a different request or a different actor is 409 `IDEMPOTENCY_KEY_REUSED`.
3. **Fields:** The category must be an active `expense_categories` row. The amount is a `Money` string greater than 0 and at most `numeric(12,2)`. The date is a real calendar date.
4. **Audit:** Each recording writes one `finance.expense.log` audit row in the same transaction, with a masked image (no vendor or description text; BR-35).
5. **No workflow:** There is no approval, rejection, edit, cancel or delete workflow for expenses, and no category management (the categories are seeded and read-only), because no permission code exists for one. This is an owner decision (2026-10-11: "expenses and approval: follow the rules exactly as they are"): the only expense permission is `finance.expense.log`. An expense recorded through the API is always `RECORDED`; `APPROVED` and `REJECTED` remain only as legacy values of the original status CHECK, which no endpoint can produce. Adding a workflow is a specification gap, not an inline decision.

**Failure mode if unenforced.** A Sub Warehouse Admin books spend against another warehouse's books; a client retry double-records an expense; an unaudited or free-text-laden audit row leaks vendor detail and breaks the money trail.

**Test contract.** (`apps/api/src/modules/finance/finance.test.ts`; one id, `BR-62a`, is used for every recording case, both mocked-repo and database/HTTP-gated)
- `BR-62a` Own-warehouse recording, 404 for a foreign warehouse (Sub), 422 for an unassigned actor naming no or an unknown warehouse, missing `Idempotency-Key` 422, replay returns the original (200) with no second row or audit row, key reuse with a different body or actor 409, unknown or inactive category 422, `Money` and calendar-date validation (including the `numeric(12,2)` bound), one masked `finance.expense.log` audit row written on the same transaction executor, and 401/403 on the route.
- `BR-62` (no letter; `apps/api/src/modules/finance/expense-voucher.test.ts`) No workflow: through the real router, `POST /admin/expenses/{id}/approve`, `/reject`, `/cancel`, `POST /admin/expense-categories`, `PATCH /admin/expense-categories/{id}` and `GET /admin/expense-categories/manage` answer the router's 404 "No route matches" for Main Warehouse Admin and Super Admin and change nothing; the list status filter refuses `CANCELLED`; the database has no decision columns and its status CHECK refuses `CANCELLED`.

---

### BR-63 — Finance reads are warehouse-scoped, and revenue is derived from completed paid orders
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Module 11 Warehouse Finance backend slice, design prototype; `db/migrations/0047_expense_finance.sql` (`finance_report_max_range_days`); module `apps/api/src/modules/finance/`; BR-30 |
| **Status** | DERIVED (the revenue definition is an UNCONFIRMED owner default, listed in Open contradictions; the Main Warehouse Admin scope was confirmed by the owner 2026-10-11) |
| **Layer** | Server-side, `apps/api/src/modules/finance/` (every read filtered in SQL by the caller's warehouse scope from `apps/api/src/rbac/warehouseScope.ts`); `system_config.finance_report_max_range_days` |
| **Scope** | Track 1 |

**Rule.** Expense, revenue and report reads are limited to the caller's warehouse; an out-of-scope row is absent (by-id 404, list/filter empty), never 403.
1. **Main Warehouse Admin:** an `own` grant with no assigned warehouse sees all four warehouses (see `warehouseScope.ts`). Confirmed by the owner 2026-10-11: a Main Warehouse Admin sees all four warehouses.
2. **Revenue** is derived from `orders`, never stored: `payment_status = 'PAID'`, `status IN ('DELIVERED', 'PICKED_UP')` and `completed_at` not null. UNCONFIRMED owner default (the `order_status` enum in the database has no `COMPLETED` value).
3. **Dates:** Revenue dates use the Asia/Kolkata day of `completed_at`.
4. **Span cap:** Report spans are capped by `system_config.finance_report_max_range_days` (default 366); a wider span is 422.
5. **Raw aggregates only:** reports return sums and counts; no profit/loss, thresholds or scores.
6. **Optional warehouse filter:** `GET /admin/finance/reports/{revenue,expenses}` accept optional `warehouseId`; an out-of-scope or inactive warehouse returns `404 NOT_FOUND`.

**Failure mode if unenforced.** One warehouse's admin reads another's spend and takings (and a 403 would confirm which ids exist); unpaid or cancelled orders inflate revenue; a UTC day boundary shifts late-evening sales into the wrong day.

**Test contract.** (`apps/api/src/modules/finance/finance.test.ts`; one id, `BR-63a`, is used for every read case)
- `BR-63a` Out-of-scope expense or revenue row and unknown id are 404 for a Sub admin, lists and filters are empty; optional `warehouseId` filter on finance reports narrows to a visible active warehouse or returns `404`; revenue is the PAID + completed-status definition; exact money sums (0.10 + 0.20 = 0.30); `from`/`to` bound `completed_at` by the Asia/Kolkata day; the report span cap is read from `system_config` (366 accepted, 367 is 422); cursor pagination; a foreign cursor is 422.

---

### BR-64 — Reports are read-only, warehouse-scoped aggregates
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Reports backend slice; module `apps/api/src/modules/reports/`; BR-30 |
| **Status** | DERIVED (the Main Warehouse Admin scope, all four warehouses, was confirmed by the owner 2026-10-11, as in BR-63) |
| **Layer** | Server-side, `apps/api/src/modules/reports/` (aggregation in SQL); warehouse predicate from `apps/api/src/rbac/warehouseScope.ts`; interim gates `inventory.goods_receipt.record` (receiving report) and `wallet.cash_topup.process` (cash top-up report); `system_config.report_max_range_days` |
| **Scope** | Track 1 |

**Rule.** Reports are read-only, warehouse-scoped aggregates.
1. **Scope:** A Sub Warehouse Admin sees only its own warehouse whatever level the permission grants it, and another warehouse's `warehouseId` is 404 `NOT_FOUND`, never 403. A Main Warehouse Admin sees all four and may filter to one.
2. **Absent, not zero:** A channel, status or day with no rows is absent from the response, never a zero row.
3. **Customers:** The customers report is counts only (no name, phone, email or address).
4. **Dates:** Day buckets are Asia/Kolkata days; `from` and `to` are inclusive days. Both must be real calendar dates with `from <= to`, and the span may not exceed `system_config.report_max_range_days` (default 366 when no row), else 422.
5. **Money:** Money is an exact decimal string computed in the database; average order value is derived from the exact sum and count.
6. **Read-only:** no report writes anything.

**Failure mode if unenforced.** A Sub Warehouse Admin reads another warehouse's sales or stock; zero-filled rows hide that a channel has no data; float sums misstate takings; a customers report with contact fields leaks personal data.

**Test contract.** (`apps/api/src/modules/reports/reports.test.ts`)
- `BR-64a` A Sub admin is confined to its own warehouse (even where the permission grants `all`); another warehouse's id is 404, for every report.
- `BR-64b` A Main admin sees all warehouses and may filter to one.
- `BR-64c` A channel, status or day with no rows is absent, not a zero row; an empty range is empty lists and 0 / 0.00.
- `BR-64d` The customers report is counts only.
- `BR-64e` `from`/`to` must be real calendar dates with `from <= to`; the span cap comes from `system_config.report_max_range_days`, falling back to 366.
- `BR-64f` Day buckets are Asia/Kolkata days and the range is inclusive of the whole IST day at both ends.
- `BR-64g` Money is exact (decimal sum computed in the database, average from exact sum and count).
- `BR-64h` Reports are GET only, 401 without a token and 403 for a farmer, and running every report leaves every source table unchanged.

---

### BR-65 — A user reads and marks read only their own notifications and the system messages visible to them
| | |
|---|---|
| **Source** | Derived rule (not client-signed): notifications and system-message read backend slice; `db/migrations/0048_announcement_reads.sql`; modules `apps/api/src/modules/notifications/` and `apps/api/src/modules/system-messages/` |
| **Status** | DERIVED (the Main Warehouse Admin visibility, every warehouse, was confirmed by the owner 2026-10-11) |
| **Layer** | Server-side, `apps/api/src/modules/notifications/` and `apps/api/src/modules/system-messages/`; the owner id and role codes come from the access token, never the request; interim permission codes `notification.own.view` / `notification.own.mark_read` (no dedicated system-message codes exist); `announcement_reads` (`0048_announcement_reads.sql`) |
| **Scope** | Track 1 |

**Rule.** A user reads and marks read only their own notifications and only the system messages visible to them.
1. **Notifications:** A notification is readable and markable only by its owner; another user's id, a non-in-app row or an unknown id is 404 `NOT_FOUND`. `POST /notifications/read-all` marks only the caller's unread in-app notifications read in one statement and is idempotent (a replay returns `updated: 0` and moves no read time).
2. **System-message visibility:** A system message (announcement) is visible when it is not deleted, `starts_at <= now()` and `ends_at` is null or in the future, and its scope matches the caller: `SYSTEM_WIDE` always; `WAREHOUSE` when `warehouse_id` is one of the caller's assigned warehouses, or any warehouse when the caller has none (Main Warehouse Admin; confirmed by the owner 2026-10-11: a Main Warehouse Admin sees all four warehouses), never for farmers or customers; `ROLE` when `role_id` is a role the caller holds; `ZONE` is never shown.
3. **Invisible means 404:** Anything not visible is 404 on get and on mark-read, and mark-read writes nothing.
4. **Read state:** Read state is per user (`announcement_reads`); marking read is idempotent and keeps the first `readAt`. Neither action writes an audit row.
5. **List:** Ordered `starts_at DESC, id DESC` with a microsecond-exact cursor; limit default 20, max 100.

**Failure mode if unenforced.** One user reads or clears another's notifications; a warehouse announcement reaches farmers, customers or another warehouse's staff; an expired or deleted notice stays visible; one admin's read hides the message from everyone else.

**Test contract.** (`apps/api/src/modules/notifications/notifications.read.test.ts` and `notifications.test.ts` for the notification half; `apps/api/src/modules/system-messages/system-messages.test.ts` for the system-message half)
- `BR-65a` A notification read is the caller's own in-app row only; another user's id, a PUSH row and an unknown id are 404; 401 without a token (notifications).
- `BR-65b` `read-all` marks only the caller's unread in-app rows read, is idempotent (replay reports 0 and moves no read time), and is not captured by the `/:id` routes (notifications).
- `BR-65c` System-message visibility by scope: Main admin, Sub admin, farmer; list item has exactly the documented fields, with no farm or warehouse leakage.
- `BR-65d` Expired, not-yet-started, soft-deleted and out-of-scope messages are invisible: 404 on get; the id param must be a uuid.
- `BR-65e` Mark-read on an invisible message is 404 and writes nothing; read state is per user; replay keeps the first `readAt`; the status filter splits unread from read.
- `BR-65f` List ordering and cursor: default limit 20, cap 100, microsecond-apart and tied `starts_at` paginate exactly once; a forged cursor or unknown filter is 422.
- `BR-65g` List, get and mark-read without a token are 401 (system messages).

---

### BR-66 — A warehouse is readable only within the caller's warehouse scope; capacity is derived; capacity changes are permissioned and audited
| | |
|---|---|
| **Source** | Requirements v1.0 §6.2; BR-23, BR-30; module `apps/api/src/modules/warehouses/` (the warehouses module); `docs/openapi.yaml` `/warehouses` endpoints |
| **Status** | DERIVED (`warehouse.own.view` was added to `docs/rbac.json` on 2026-10-09 as a specification gap pending owner approval; who may set capacity is open contradiction 5) |
| **Layer** | Server-side, `apps/api/src/modules/warehouses/` (warehouse predicate from `apps/api/src/rbac/warehouseScope.ts`); `warehouse.own.view` (SUB_WH_ADMIN = own), `warehouse.capacity.set` in `docs/rbac.json` |
| **Scope** | Track 1 |

**Rule.** A warehouse is readable only within the caller's warehouse scope; capacity is a derived read; capacity changes are permissioned and audited.
1. **Scope:** A Sub Warehouse Admin reads only its own warehouse; any other id and any unknown id returns the same 404 `NOT_FOUND`, never 403 (`warehouse.own.view`, BR-30).
2. **Capacity is derived, read-only:** `used` = sum of `qty_available` of the warehouse's `ACTIVE` batches; `available` = capacity minus used (negative when over capacity, never clamped); `utilization` = used / capacity x 100 rounded to 2 decimals; a null capacity yields null capacity-derived fields. `used` is a derivation, not a business rule.
3. **Changing capacity** needs `warehouse.capacity.set`, writes one `warehouse.capacity.set` audit row in the same transaction with before/after images of `capacityKg` only (BR-35), and never touches inventory.

**Failure mode if unenforced.** A Sub Warehouse Admin enumerates other warehouses (a 403 would confirm which ids exist); a capacity figure stored instead of derived drifts from stock; an unaudited or unpermissioned capacity change alters quotas silently; a capacity edit that rewrites batches corrupts the ledger-derived balances.

**Test contract.** (`apps/api/src/modules/warehouses/warehouses.test.ts`)
- `BR-66a` A Sub admin reads its own warehouse and gets 404 for every other and for an unknown id, with no existence signal; Main/Super/Tohfa read all four.
- `BR-66b` Capacity is derived from `ACTIVE` batches of that warehouse only; utilization is rounded to 2 decimals; over capacity is not clamped; no batches means used 0.
- `BR-66c` Capacity changes need `warehouse.capacity.set` (Sub is 403); a bad body (missing `capacityKg`, unknown field) is 422.
- `BR-66d` One audit row on the same transaction with masked before/after images; an unknown warehouse writes no audit row.
- `BR-66e` A capacity change leaves batches and the stock ledger untouched.

---

### BR-67 — A user sees only their own live sessions, and no secrets
| | |
|---|---|
| **Source** | Derived rule (not client-signed): active-sessions backend slice; module `apps/api/src/modules/auth/`; `docs/openapi.yaml` `GET /auth/me/sessions` and `GET /auth/me` |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/auth/`; the owner comes only from the access token, never the request |
| **Scope** | Track 1 |

**Rule.** A user sees only their own live sessions and no secrets.
1. **Live only:** `GET /auth/me/sessions` returns only the caller's sessions that are neither revoked nor expired, newest first, capped at 50.
2. **Allow-list:** the response holds exactly `id`, `platform`, `userAgent`, `issuedAt`, `lastSeenAt`, `lastSeenIp`, `expiresAt`, `isCurrent` (boolean indicating if the session matches the caller's access token session id, BR-82), and never refresh-token hashes, token ids, device ids or push tokens.
3. **`/auth/me`:** additionally returns `status`, `createdAt` and `lastLoginAt` (nullable); additive, existing fields unchanged.

**Failure mode if unenforced.** One user sees another's devices and IPs; a leaked refresh-token hash or device id lets an attacker replay or fingerprint a session.

**Test contract.** (`apps/api/src/modules/auth/auth.sessions.test.ts`)
- `BR-67a` Only live sessions are listed (revoked and expired are excluded); 401 without a token or with a malformed one.
- `BR-67b` Another user's sessions are never listed.
- `BR-67c` Exactly the allow-listed keys (including `isCurrent`), and no secrets.
- `BR-67c / BR-82` `GET /auth/me/sessions` includes `isCurrent` marker matching caller access token.
- `BR-67d` Newest first, capped at 50.
- `BR-67e` A user with no live sessions gets an empty array, not 404.
- `BR-67f` Every role can list its own sessions.
- `BR-67g` `/auth/me` returns `status`, `createdAt` and `lastLoginAt`, with `lastLoginAt` null (not omitted) for a user who has never logged in.

### BR-68 — Farmer listing writes are idempotent (Idempotency-Key)
| | |
|---|---|
| **Source** | `docs/openapi.yaml` `IdempotencyKeyHeader` (required on these POSTs); root `CLAUDE.md` §2.4. Specification gap closed 2026-10-09: the header was declared but ignored. |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/http/idempotency.ts` over `idempotency_keys` (`0045_listing_idempotency.sql`), used by `listings.service.ts` and `counter-offers.service.ts` |
| **Scope** | Track 1 |

**Rule.** `POST /listings`, `POST /listings/{id}/withdraw` and the farmer counter-offer responses (`accept`, `reject`, `counter`) require an `Idempotency-Key`. A missing or blank key is 422 `VALIDATION_FAILED`. Replaying a key with the same request by the same user returns the original response and writes no second row, audit row or notification. The same key with a different request (different body, target or operation) is 409 `IDEMPOTENCY_KEY_REUSED`. Keys are scoped to the acting user, so two users may use the same key string. The claim is made in the same transaction as the operation, so a refused or failed attempt leaves no claim and parallel requests with one key run the operation once. Keys are retained 24 hours (the spec's figure). The admin listing operations (`approve`, `reject`, `counter-offers`) are not covered yet: their only client, admin-web, sends no key.

**Failure mode if unenforced.** A mobile retry after a dropped response creates a duplicate listing or counter round, or turns a successful withdraw/accept into a spurious 409 the farmer reads as failure.

**Test contract.** (`apps/api/src/modules/listings/listing-idempotency.test.ts`, `counter-offers.test.ts`)
- `BR-68a` Missing, empty or blank key on each of the five operations → 422 `VALIDATION_FAILED` naming `header.Idempotency-Key`; nothing is written.
- `BR-68b` A replay returns the original body with no second row, audit row or round; a replayed withdraw is not `LISTING_NOT_PENDING`.
- `BR-68c` The same key with a different body or on a different operation → 409 `IDEMPOTENCY_KEY_REUSED`; nothing more is written.
- `BR-68d` Five parallel requests with one key run the operation exactly once and all return its result.
- `BR-68e` Different users using the same key string do not collide.
- `BR-68f` A refused attempt is not remembered; the key works once the cause is fixed.
- `BR-68g` A key older than 24 hours is released for a new request.

---

### BR-69 — Registration step bodies are validated; no farmer is created without a farm
| | |
|---|---|
| **Source** | Derived rule (not client-signed): QA review fixes, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/farmer-applications/` (`farmer-applications.schema.ts`, `farmer-applications.routes.ts`, `farmer-applications.service.ts`) |
| **Scope** | Track 1 |

**Rule.** `PATCH /farmers/applications/{id}/steps/{step}` validates the body against that step's strict schema before anything is saved. Unknown keys, a malformed `dob` or `aadhaarLast4` (exactly 4 digits; the value is never echoed), a location without `id`, `label` or `areaAcres`, out-of-range coordinates, an unclosed polygon ring, and an empty `locations` list are all 422 `VALIDATION_FAILED`. Partial drafts are allowed: fields present are checked, absent fields are left alone. A full Aadhaar number is accepted but dropped before storage (BR-33b). `POST .../submit` re-validates the stored step-3 data and refuses with 422, naming the step, unless at least one farm location carries a boundary or a GPS position (and the mandatory `ID_PROOF` and `FARM_DOC` documents exist). `POST /admin/farmer-applications/{id}/approve` refuses with 422 and writes nothing if the application has zero farm locations.

**Open note.** The "boundary or GPS position at submit" reading is the implementer's interpretation of the spec's "GPS/FMB boundary — GPS capture with manual lat/lng fallback" (contradiction 17). Whether `aadhaarLast4` and `dob` are required at submit is a product decision not yet made.

**Failure mode if unenforced.** A step save wipes a good boundary, an incomplete application reaches review, or an admin approves a VERIFIED farmer with no land.

**Test contract.** (`apps/api/src/modules/farmer-applications/registration-validation.test.ts`)
- `BR-69a` Step 3 `{"locations":[]}` is 422 and the earlier boundary survives.
- `BR-69b` Submit with no located farm location is 422 naming step 3 and the application stays a draft.
- `BR-69c` Approving with zero locations is 422 and writes no user, farmer, farm, status change or audit row.
- `BR-69d` The mobile app's real payloads (`DD / MM / YYYY` dob, Title-case gender, `{documents: []}`) are accepted.
- `BR-69e` A bad `aadhaarLast4` or `dob` is 422 and the value is not echoed.
- `BR-69f` Unknown keys are 422 on every step.
- `BR-69g` Bad coordinates, an unclosed ring, or a missing `id` / `label` / `areaAcres` are 422.
- `BR-69h` (added 2026-11-11, spec gap: no rule covered approval onto an existing `farmers` row) When a `farmers` row already exists for the applicant's user, approval fills each step-1/step-2 data column (`dob`, `gender`, `pincode`, `address_line1`, `village`, `taluk`, `district`, `aadhaar_last4`, `farming_experience_years`, `zone_id`) only where it is still NULL, and never overwrites a value the row already holds; status columns are set as before. Tests: `farmer-applications.test.ts` (unit SQL shape, and a PostgreSQL round trip).

---

### BR-70 — A payout's bank account must be an active destination of the farmer being paid
| | |
|---|---|
| **Source** | Derived rule (not client-signed): QA review fixes, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/payouts/` (`payouts.service.ts`, `payouts.repo.ts`); `farmer_bank_accounts`; `apps/api/src/http/idempotency.ts` for the key claim (`idempotency_keys`, `0045_listing_idempotency.sql`) |
| **Scope** | Track 1 |

**Rule.** When `bankAccountId` is supplied to `POST /admin/payouts` it must reference a row of `farmer_bank_accounts` (bank account or UPI destination) whose `farmer_id` is the payout's farmer and whose `deleted_at` is null. Otherwise the response is 404 `NOT_FOUND`; the body is identical whether the id does not exist, belongs to another farmer, or is soft-deleted (BR-36). Nothing is written: no payout, no audit row, no idempotency claim. The check runs inside the payout transaction after the farmer row lock, the same lock the destination delete path takes, so a destination cannot be deleted between the check and the insert.

**Open note.** BR-53 item 1 says an account with a null `account_number_token` is display-only and cannot be a payout destination. Taken literally no account could be attached to a payout, which contradicts BR-53 item 4. Tokenisation is an open owner decision, so this check is not enforced (contradiction 16).

**Failure mode if unenforced.** One farmer's money is sent to another farmer's account.

**Test contract.** (`apps/api/src/modules/payouts/payout-bank-account.test.ts`)
- `BR-70a` Another farmer's account is 404 and writes nothing.
- `BR-70b` The farmer's own account is accepted.
- `BR-70c` The farmer's own deleted account is 404.
- `BR-70d` The 404 bodies are identical (nonexistent, another farmer's, deleted).
- `BR-70e` A refusal does not consume the idempotency key.
- `BR-70f` A payout waits for a concurrent destination delete and then refuses.

---

### BR-71 — Listing numbers are unique under concurrency and never reused
| | |
|---|---|
| **Source** | Derived rule (not client-signed): QA review fixes, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/listings/listings.repo.ts` (`generateListingNumber`), inside the creating transaction |
| **Scope** | Track 1 |

**Rule.** A listing number is `LST-<calendar year>-<zero-padded sequence>` (year as the generator already computes it). The next number is one more than the highest existing numeric suffix for that year, chosen inside the creating transaction under a transaction-scoped advisory lock, so concurrent creates by any farmers get distinct numbers and never fail on the `listing_number` unique constraint. A gap is never refilled.

**Failure mode if unenforced.** Two simultaneous creates pick the same number and one farmer gets a 500 on a valid request.

**Test contract.** (`apps/api/src/modules/listings/listing-number.test.ts`)
- `BR-71a` 20 parallel creates by 20 farmers all succeed with distinct numbers in the existing format.
- `BR-71b` The number follows the highest suffix of the year, and other years do not move it.

---

### BR-72 — Payout creation and approval are replay-safe, and payout numbers are unique under concurrency
| | |
|---|---|
| **Source** | Derived rule (not client-signed): QA review fixes, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/payouts/` (`payouts.routes.ts`, `payouts.service.ts`, `payouts.repo.ts`); `apps/api/src/http/idempotency.ts` over `idempotency_keys` (`0045_listing_idempotency.sql`) |
| **Scope** | Track 1 |

**Rule.** `POST /admin/payouts` and `POST /admin/payouts/{id}/approve` require an `Idempotency-Key`; missing or blank is 422 `VALIDATION_FAILED`; any non-blank value up to 255 characters is accepted. The key is claimed in `idempotency_keys` in the same transaction as the payout or approval, scoped to the acting admin and retained 24 hours. A replay with the same request by the same admin returns the original response and writes no second payout, approval, audit row or notification. The same key with a different request is 409 `IDEMPOTENCY_KEY_REUSED`. Concurrent requests with one key execute once. A refused attempt leaves no claim. Approval takes a row lock on the payout, so two approvers cannot both release it; the loser is 409 `INVALID_STATE_TRANSITION`. A payout number is `PO-<year>-<six-digit sequence>`, chosen inside the creating transaction under a transaction-scoped advisory lock as the highest existing suffix of that year plus one.

**Failure mode if unenforced.** A retry or double click pays the farmer twice; two approvers both release the same dual-approval payout; two simultaneous payouts pick the same number and one gets a 500.

**Test contract.** (`apps/api/src/modules/payouts/payout-idempotency.test.ts`)
- `BR-72a` A missing, blank or over-long key is 422 and creates nothing.
- `BR-72b` A replay returns the original body with one payout, one audit row and one event.
- `BR-72c` A changed request under the same key is 409.
- `BR-72d` Parallel same-key requests create one payout.
- `BR-72e` Keys are per admin.
- `BR-72f` A refused attempt leaves no claim.
- `BR-72g` A key older than 24 hours is released.
- `BR-72h` Approve requires the key and replays to the original 200 with one approval.
- `BR-72i` Racing approvers: one succeeds, one gets 409, and a held payout row lock makes approve wait.
- `BR-72j` 20 parallel payouts all succeed with distinct numbers in the existing format.
- `BR-72k` The number follows the highest suffix of the year and other years do not move it.

---

BR-73 — withdrawn 2026-10-11: expense approval, cancellation and category management are not defined by the rules; the owner decided to follow the rules as written (BR-62).

---

### BR-74 — A daily cash close is computed from the ledger, stored once, and never changed
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Sub Warehouse backend, modules 11-16 completion, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/finance/` (cash-close routes, service, repo); `cash_closes` (`0050_cash_closes.sql`, append-only through `app_make_append_only`); `apps/api/src/http/idempotency.ts` |
| **Scope** | Track 1 |

**Rule.** For one warehouse and one Asia/Kolkata day the system computes: cash sales (paid completed `CASH` orders, the BR-63 revenue definition), cash top-ups (successful `CASH` top-ups of the warehouse) and cash expenses (every `CASH` expense of that day that is not soft-deleted: expenses are only recorded, BR-62, so no status is excluded). Opening cash is the counted cash of the latest earlier close, 0 if none; expected cash is opening + sales + top-ups - expenses, in exact arithmetic. A close stores those figures with the counted cash, the difference, a note and the closer. `cash_closes` is append-only; there is one close per warehouse and day (a second is 409 `CONFLICT`, with no correction row: the stricter reading); a future day is 422; `Idempotency-Key` is required; one masked audit row is written in the same transaction (no note text). `GET` daily-summary is computed, not stored. Permission `finance.cash_close.manage` (Super Admin, TOHFA Admin and Main all, Sub own). No tolerance is judged on the difference.

**Failure mode if unenforced.** A day is closed twice, figures drift from the ledger, or notes leak through the audit log.

**Test contract.** (`apps/api/src/modules/finance/cash-close.test.ts`)
- `BR-74a` Request and response schemas (counted cash is a `Money` string, real date, bounded note, strict bodies, negative difference allowed) and the computed cash sales, top-ups and expenses for one warehouse and Kolkata day.
- `BR-74b` Opening cash is the counted cash of the latest earlier close, 0 with none; later closes and other warehouses are ignored.
- `BR-74c` A close records the system figures, counted cash, difference, note, closer and one masked audit row in the same transaction; no difference is ever refused.
- `BR-74d` A second close of the same warehouse and day with a new key is 409 `CONFLICT` and writes nothing; another day or warehouse is fine.
- `BR-74e` Replay returns the original close with no second row or audit row; a different body is 409 `IDEMPOTENCY_KEY_REUSED`; a missing key is 422.
- `BR-74f` A future day, an unknown or inactive warehouse is 422; a Main admin must name the warehouse.
- `BR-74g` A Sub admin closes only its own warehouse and gets 404 for another, for the summary and the close.
- `BR-74h` Closing an earlier day after a later one is recorded with its own opening; no ordering rule is invented.
- `BR-74i` A close can never be updated or deleted, the arithmetic is enforced by CHECKs and the day is unique at the database level.
- `BR-74j` The close list is scoped, newest first, filterable and cursor-paginated; by-id is 404 out of scope.
- `BR-74k` Every cash-close route is 401 without a token and 403 for farmer, customer and Farmer Admin.
- `BR-74l` Sub admin over HTTP: summary, close 201, replay 200, second close 409, summary then shows closed.
- `BR-74m` Main and TOHFA Admin close a named warehouse; they must name it; another Sub warehouse id in the body is 404.
- `BR-74n` Validation errors are 422 and write nothing (no key, float or negative cash, bad or future date, unknown field or warehouse).

---

### BR-75 — An expense voucher is a derived, read-only document
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Sub Warehouse backend, modules 11-16 completion, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/finance/` (voucher route, service) |
| **Scope** | Track 1 |

**Rule.** `GET /admin/expenses/{id}/voucher` returns a derived read-only payment voucher numbered `VCH-<YYYYMMDD>-<first 8 hex of the expense id>` (a stored sequential number would need a sequence, which is not invented). It carries the expense fields and the recorder's name, and no authorizer (there is no approval workflow, BR-62). It is gated by `finance.expense.log` (an interim gate named in SPEC_GAPS). An out-of-scope expense is 404. Revenue vouchers and a vouchers list are NOT built (the design does not define them).

**Failure mode if unenforced.** A voucher names an authorizer although nobody approves expenses, its number changes between two prints, or it exposes another warehouse's expense.

**Test contract.** (`apps/api/src/modules/finance/expense-voucher.test.ts`)
- `BR-75a` The number shape is `VCH-<yyyymmdd>-<8 upper-case hex>`; the voucher is derived from the expense (expense fields, recorder name), is the same on every read, and carries no authorizer or decision field, even for a row with a legacy `APPROVED` status.
- `BR-75b` Warehouse scope: another warehouse, an unknown or a deleted expense is 404; Main reads every warehouse.
- `BR-75c` Over HTTP the voucher is 401 without a token and 403 for farmer, customer and Farmer Admin; it answers 200 for the own warehouse and Main, 404 for another warehouse, and carries the derived number.

---

### BR-76 — CSV exports are the same scoped, capped read as the source report, with injection-safe cells
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Sub Warehouse backend, modules 11-16 completion, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/report-exports/`; `system_config.export_max_rows` (`0051_export_max_rows_config.sql`) |
| **Scope** | Track 1 |

**Rule.** `GET /admin/exports/<report>` (one literal path per report: `sales`, `receiving`, `inventory`, `returns`, `customers`, `cash-topups`, `expenses`, `finance-revenue`, `finance-expenses`) returns the same warehouse-scoped, range-capped read as the source report or finance endpoint, as a CSV attachment.
1. **Permission:** `report.export.file` AND the source data permission; a farmer or customer scope is 403. Main Warehouse Admin holds `view` on `report.export.file` and is allowed (UNCONFIRMED default, contradiction 26).
2. **Scope:** Sub is confined to its own warehouse; another warehouse's id is 404, and a non-existent id from Main is 404 too.
3. **Caps:** the span cap is the source report's own (`report_max_range_days` or `finance_report_max_range_days`). More data rows than `system_config.export_max_rows` (default 50000, UNCONFIRMED) is 422 and is never truncated.
4. **Cells:** a cell starting with `=`, `+`, `-`, `@`, tab or CR is quote-prefixed (injection guard); RFC 4180 quoting; money as 2-decimal strings; no customer PII (the customers export is counts only; the expenses export omits vendor, description and recorder).
5. **Audit:** one masked `report.export` audit row (report, warehouse, from, to, row count) in the request transaction; none on a refusal.
6. **Layout:** the column layout (long format with sections for aggregates) is the implementer's choice (UNCONFIRMED).

**Failure mode if unenforced.** A spreadsheet formula runs on the recipient's machine, a Sub admin downloads another warehouse's data, an export silently truncates, or customer PII leaves in a file.

**Test contract.** (`apps/api/src/modules/report-exports/report-exports.test.ts`)
- `BR-76a` Each of the nine reports returns the exact scoped figures as CSV (2-decimal money strings, Kolkata-day buckets, filters honoured); a header-only file is the header and a CRLF.
- `BR-76b` A Sub admin gets only its own warehouse in every export, and another warehouse is 404.
- `BR-76c` A Main admin may export any warehouse id or all, and a non-existent warehouse id is 404.
- `BR-76d` A cell starting with a trigger character is quote-prefixed and stays prefixed in the file; a number column is never prefixed.
- `BR-76e` RFC 4180 quoting of commas, double quotes, CR and LF, with CRLF row endings; a null cell is empty.
- `BR-76f` More rows than `export_max_rows` is 422 on `query.to` and never truncated, exactly the cap is allowed; the migration seeds 50000 and a missing row falls back to it.
- `BR-76g` The customers export carries counts only (no name, phone, e-mail, customer code or address).
- `BR-76h` One masked `report.export` audit row on the request transaction; none on a refused request.
- `BR-76i` Over HTTP: 401 without a token, 403 for farmer, customer and Farmer Admin; Main and Super Admin may export; an unknown report or a write verb is 404.
- `BR-76j` The nine report names are exactly the documented ones; per-report parameter and range validation (422, no audit row); the inventory snapshot has no range.
- `BR-76k` The file name is built only from safe characters, whatever the warehouse code holds.
- `BR-76l` A scope carrying a customer or farmer id is 403 and reads nothing.

---

### BR-77 — Tasks and alerts are derived live from existing records, inside the caller's scope
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Sub Warehouse backend, modules 11-16 completion, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/tasks-alerts/`; thresholds in `system_config` (`0052_task_alert_states.sql`) |
| **Scope** | Track 1 |

**Rule.** Tasks and alerts are never stored. `GET /admin/tasks` and `GET /admin/alerts` compute them from: returns (`PENDING` inspection, `INSPECTED` approval), goods receipts `AWAITING_QC`, orders `CONFIRMED` / `PACKED` / `READY_FOR_PICKUP`; and, for alerts, `ACTIVE` batches near expiry, low stock per warehouse + crop + grade, and capacity near full.
1. **Scope:** Sub sees its own warehouse only; an item whose condition cleared is not returned; a key out of scope, never derived or cleared is 404; a non-visible `warehouseId` filter is 404.
2. **Allow-list:** titles and messages are machine keys with params (no English in the API; no customer or farmer ids).
3. **Thresholds** come from `system_config`: `low_stock_threshold_kg`, `alert_batch_expiry_days` (7) and `alert_capacity_utilization_percent` (90). The last two are PLACEHOLDER values (UNCONFIRMED, contradiction 25). A missing or unusable threshold means that alert type is not raised.
4. **Permissions** `task.own.view` and `alert.own.view` (Super Admin, TOHFA Admin, Main all; Sub own) are spec gaps and are not checked per source.
5. **Not built:** listing and counter-offer tasks (no warehouse before a purchase order), priority, assignee and in-progress, an expense-approval alert, a goods-receipt mismatch alert, a cash top-up alert, and alert severity.

**Failure mode if unenforced.** A Sub admin sees another warehouse's work, a stale task lingers after its cause is gone, or ids and free text of customers and farmers leak into a notification-style payload.

**Test contract.** (`apps/api/src/modules/tasks-alerts/tasks-alerts.test.ts`)
- `BR-77a` A `PENDING` return is a `RETURN_INSPECTION` task and an `INSPECTED` one a `RETURN_APPROVAL` task; later states are not tasks.
- `BR-77b` A goods receipt `AWAITING_QC` is a `GOODS_RECEIPT_QC` task; once checked it is not.
- `BR-77c` An order is a pack, dispatch or pickup-OTP task by its status, with the delivery date as `dueOn`; other statuses are not tasks.
- `BR-77d` An `ACTIVE` batch with stock expiring within `alert_batch_expiry_days` (past expiry included) is a `BATCH_NEAR_EXPIRY` alert.
- `BR-77e` A warehouse + crop + grade whose active stock is below `low_stock_threshold_kg` is a `LOW_STOCK` alert.
- `BR-77f` A warehouse at or above `alert_capacity_utilization_percent` of its capacity is a `CAPACITY_NEAR_FULL` alert; no capacity, no alert.
- `BR-77g` A Sub admin sees only its own warehouse, Main sees every warehouse, and a `warehouseId` filter on another warehouse is 404.
- `BR-77h` Pagination is stable (newest first, ties by key, no skip or repeat, bad cursors 422).
- `BR-77i` The summary counts open tasks per type, leaves out tasks the caller marked done, and honours the warehouse filter.
- `BR-77j` Acting on an item that is out of scope, never derived or whose condition has cleared is 404 and writes nothing.
- `BR-77k` Responses are allow-listed machine data: no customer or farmer id, no user-facing English, keys that match the type.
- `BR-77l` Every route is 401 without a token and 403 `problem+json` for farmer, customer and Farmer Admin.

---

### BR-78 — What a user does to a task or alert is that user's own state
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Sub Warehouse backend, modules 11-16 completion, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/tasks-alerts/`; `task_alert_states` and `system_config.alert_snooze_max_hours` (`0052_task_alert_states.sql`) |
| **Scope** | Track 1 |

**Rule.** Done (task), dismiss and snooze (alert) are stored per user in `task_alert_states`: not audited, not append-only; the last action wins; state is isolated between users. A snooze `until` must be in the future and at most `system_config.alert_snooze_max_hours` (168, a PLACEHOLDER: UNCONFIRMED) ahead (422 on `body.until`). A finished snooze no longer hides the alert. When an item's condition clears, the user's state for it is deleted at their next list (a write inside a GET, limited to that user's own preference rows).

**Failure mode if unenforced.** One admin's dismissal hides an alert from a colleague, a cleared alert that returns stays dismissed forever, or a snooze hides an alert indefinitely.

**Test contract.** (`apps/api/src/modules/tasks-alerts/tasks-alerts.test.ts`)
- `BR-78a` Done hides a task from the open list and shows it in the done list; dismiss hides an alert from both lists; snooze moves it to the snoozed list with its end time; the last action wins and replays are idempotent.
- `BR-78b` A snooze that has ended no longer hides the alert.
- `BR-78c` When the condition clears the state is forgotten, per user and only for that user's own cleared items; a condition that returns starts un-dismissed.
- `BR-78d` One user's done, dismiss and snooze never touch another user's list; a task key and an alert key never share state; the user id comes from the scope.
- `BR-78e` Only the canonical item key of the right kind is accepted.
- `BR-78f` The snooze body is one ISO instant ending in the future and no later than `alert_snooze_max_hours` (168 when missing or unusable).
- `BR-78g` Dismiss, snooze and done write no `audit_log` row.

---

### BR-79 — A warehouse's storage locations are warehouse-scoped, audited, never deleted, and never touch stock
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Sub Warehouse backend, modules 11-16 completion, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-ops/` (storage locations); `storage_locations` (`0053_storage_locations.sql`) |
| **Scope** | Track 1 |

**Rule.** A warehouse has named storage locations: a code (unique per warehouse, case-insensitively, and immutable), a name, a free-text type, an optional display-only capacity in kg, and an active flag. Reads need `inventory.batch.view` and are warehouse-scoped (another or an unknown warehouse is the same 404). Writes need `warehouse.storage_location.manage` (Super Admin, TOHFA Admin and Main all; Sub none: UNCONFIRMED). One masked audit row is written per change in the same transaction; a no-op writes nothing; there is no delete (deactivate instead). Managing locations never writes `inventory_batches` or the stock ledger. **Amended 2026-10-26 by BR-125:** locations form a per-warehouse tree (`parentId`, derived `level`), a batch is linked to its location at quality check (`inventory_batches.storage_location_id`, the free text is kept), the reads carry used kg and batch counts, and deactivating a location in use is refused.

**Failure mode if unenforced.** A Sub admin reads or edits another warehouse's locations, a code is reused so labels become ambiguous, or a location edit silently moves stock.

**Test contract.** (`apps/api/src/modules/warehouse-ops/storage-locations.test.ts`)
- `BR-79a` A Sub admin lists and reads its own warehouse and gets the same 404 for another and for an unknown warehouse; the list query is strict, paged and searchable.
- `BR-79b` The code is unique per warehouse, case-insensitively, and reusable in another warehouse; create body validation; a duplicate is 409; roles other than the managers are 403.
- `BR-79c` Update changes only the named fields, can clear type and capacity, never the code; deactivate and reactivate filter the list; there is no `DELETE` route.
- `BR-79d` One masked audit row per change in the same transaction, with the real changed field names and no name; it rolls back with the change.
- `BR-79e` Managing locations never touches `inventory_batches`, the stock ledger or another warehouse.
- `BR-79f` The service refuses a scope that does not cover the warehouse, even for a write.

---

### BR-80 — Warehouse profile edits are narrow and audited; performance is exact counts only
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Sub Warehouse backend, modules 11-16 completion, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-ops/` (profile and performance); `system_config.report_max_range_days` |
| **Scope** | Track 1 |

**Rule.**
1. **Profile:** `PATCH /warehouses/{id}` edits the contact phone (E.164 or null) and operating hours only (strict body). Permission `warehouse.profile.edit` (Super Admin, TOHFA Admin and Main all; Sub none: UNCONFIRMED). `operatingHours` has one strict shape: 7 weekdays, each closed or `HH:MM` open before close, no overnight (UNCONFIRMED default). A no-op writes nothing; otherwise one masked audit row (changed field names, never the phone or hours). No warehouse create or delete exists (BR-23).
2. **Performance:** `GET /warehouses/{id}/performance?from&to` returns only exact counts and sums for the inclusive Asia/Kolkata range: orders placed, fulfilled (`PICKED_UP` or `DELIVERED`) and cancelled, goods receipts, return requests and stock-ledger movements. The span is capped by `report_max_range_days` (fallback 366). It is gated by the existing `warehouse.all.view`, as in the design (so Sub gets 403), and carries no score, rate, target or ranking.
3. **Not built:** capacity targets. Warehouse documents were built on 2026-10-12 as BR-105.

**Failure mode if unenforced.** A profile edit overwrites an immutable column or leaks a phone number through the audit log; the performance read invents a score nobody defined.

**Test contract.** (`apps/api/src/modules/warehouse-ops/warehouse-profile.test.ts`, `warehouse-performance.test.ts`)
- `BR-80a` The body takes `contactPhone` and `operatingHours`, at least one and nothing else; only those two columns change.
- `BR-80b` `operatingHours` accepts a full week of closed or open/close days and rejects a missing weekday, unknown key, malformed time, open not before close and contradictory flags.
- `BR-80c` Roles: 401 without a token, 403 for farmer, customer, Farmer Admin and Sub; Super Admin, TOHFA Admin and Main edit any warehouse; the service refuses a scope that does not cover the warehouse.
- `BR-80d` One audit row per change, masked (field names only, never the phone or hours), rolled back with the change.
- `BR-80e` A change that alters nothing writes and audits nothing; an unknown warehouse is 404 with no audit row.
- `BR-80f` Exact counts and sums for the warehouse and the inclusive IST range, single day works, an empty range is zeros and empty lists.
- `BR-80g` The response carries only counts, sums and breakdowns: no score, rate, target, ranking or SLA.
- `BR-80h` The range needs real dates with `from <= to`; the span cap is `report_max_range_days` (the limit itself allowed; 366 if missing).
- `BR-80i` Another or an unknown warehouse is the same 404; 401 without a token; 403 for farmer, customer, Farmer Admin and Sub.
- `BR-80j` Reading performance writes nothing (no audit row, no changed table) and has no write route.
- `BR-23b` There is no endpoint that creates or deletes a warehouse, for any role (asserted in `warehouse-profile.test.ts`).

---

### BR-81 — A Sub Warehouse Admin is created bound to exactly one active warehouse, within a per-warehouse cap
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Sub Warehouse backend, modules 11-16 completion, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-ops/` (sub-admin routes, service, repo); `system_config.sub_wh_admin_max_per_warehouse`, `admin_profiles`, `user_roles` (`0054_sub_wh_admin_staffing.sql`) |
| **Scope** | Track 1 |

**Rule.** `POST /admin/sub-warehouse-admins` and `GET` (`admin.sub_wh_admin.create`: Super Admin, TOHFA Admin and Main, matching `creationRules`) create only a `SUB_WH_ADMIN` bound to exactly one existing active warehouse: a missing warehouse is 422 `WAREHOUSE_REQUIRED` (BR-25a); a warehouse outside the caller's scope is 404; a taken mobile is 409 and never echoed. The cap is `system_config.sub_wh_admin_max_per_warehouse` live admins (default 5; UNCONFIRMED reading of BR-25 "5 incl. standby", contradiction 24; disabled admins do not count; the warehouse row is locked against concurrent creates; over the cap is 409). The account is created `ACTIVE` with NO password (the admin sets one through forgot-password), with an `admin_profiles` code `SWA-001...` and a `user_roles` row. Account, profile, assignment and one masked audit row (role, warehouse, code; no name or mobile) are one transaction. The list shows live assignments only and never a mobile number. Deactivation of a Sub Warehouse Admin is NOT built (no permission defines who may).

**Failure mode if unenforced.** A Sub admin exists with no warehouse and therefore wide scope, a warehouse accumulates unlimited admins under concurrent creates, or a mobile number leaks.

**Test contract.** (`apps/api/src/modules/warehouse-ops/sub-admins.test.ts`)
- `BR-81a` The created account is `ACTIVE` with no password and signs in only after the existing forgot-password flow sets one, as `SUB_WH_ADMIN` of that warehouse only.
- `BR-81b` One account, one admin profile and one warehouse-scoped assignment with `assigned_by` = the creator; the body needs a name and an E.164 mobile and is strict.
- `BR-81c` An unknown or inactive warehouse is 422, a taken mobile is 409, a scope that does not cover the warehouse is 404.
- `BR-81d` At most `sub_wh_admin_max_per_warehouse` live admins per warehouse (the 6th under the default is 409), a disabled admin frees its slot, a missing or unusable config falls back to 5; no update or delete route.
- `BR-81e` One masked audit row in the same transaction (no name, no mobile); it rolls back with the account.
- `BR-81f` The list shows live assignments only, scoped, never a mobile; Super Admin, TOHFA Admin and Main list, other roles are 403.
- `BR-23b` No warehouse create or delete exists (see BR-80; `warehouse-profile.test.ts`).
- `BR-25a` Creating a `SUB_WH_ADMIN` without a warehouse is 422 `WAREHOUSE_REQUIRED` and creates nothing (`sub-admins.test.ts`).
- `BR-25b` The database rejects a `SUB_WH_ADMIN` assignment without a warehouse inserted directly (`sub-admins.test.ts`).
- `BR-28a` Exactly the 8 allowed (creator, target) pairs of `creationRules` hold a grant, and `SUB_WH_ADMIN` is creatable by exactly Super Admin, TOHFA Admin and Main (`sub-admins.test.ts`).
- `BR-28b` A request cannot name a role: this endpoint can only ever create a `SUB_WH_ADMIN` (`sub-admins.test.ts`).

---

### BR-82 — Own-profile edit, admin notification categories, and admin help are narrow, masked and audited
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Sub Warehouse backend, modules 11-16 completion, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/auth/` (profile), `apps/api/src/modules/notification-preferences/` (admin categories), `apps/api/src/modules/help-support/` (help); `0055_help_support_admin_notification_categories.sql` |
| **Scope** | Track 1 |

**Rule.**
1. **Own profile:** `PATCH /auth/me` (`auth.profile.edit_own`: Super Admin, TOHFA Admin, Farmer Admin, Main and Sub all; farmer and customer none) edits only `fullName` (2-120) and `preferredLocale` (`en` or `ta`). `mobile` or `email` in the request is 403 `FIELD_LOCKED` (BR-33) and nothing is applied; any other key or an empty body is 422. The response is the `GET /auth/me` shape. A real change writes one masked `auth.profile.update_own` audit row (field names only); a no-op writes nothing.
2. **Admin notification preferences:** `GET /notification-preferences/admin` and `PATCH .../admin/{category}` (`notification.own.admin_preferences`, admin roles only) over 14 categories in screen order: `IN_APP_MASTER`, `GOODS_RECEIVING`, `INVENTORY_ALERTS`, `WAREHOUSE_OPERATIONS`, `TASK_ALERTS`, `EXCEPTION_ALERTS`, `ORDER_CONFIRMED`, `ORDER_DISPATCHED`, `ORDER_DELIVERED`, `WALLET_CREDITED`, `PAYOUT_RELEASED`, `SYSTEM_MESSAGES`, `MAINTENANCE_MESSAGES`, `SECURITY_ALERTS`. Default enabled; sparse ("no row = enabled"); farmers and customers cannot read or set them; the five original categories and their defaults are unchanged. The admin categories are stored preferences only: no admin event maps to them yet (contradiction 28).
3. **Help and support:** `GET /admin/help` serves published plain-text articles by locale and category plus a contact card (`help.article.view`: admin roles). Article and contact writes are Super Admin and TOHFA Admin only (`help.article.manage`) and are audited masked (no title, body, phone or e-mail). Nothing is seeded and no phone or e-mail is invented (`system_config` `help.contact.phone` / `help.contact.email` are null until set). Admin support tickets are NOT built.

**Failure mode if unenforced.** A user changes their locked mobile or e-mail through a profile screen, a farmer reads or sets admin preferences, or help text and contact details leak into the audit log.

**Test contract.** (`apps/api/src/modules/auth/auth.profile.test.ts`, `apps/api/src/modules/notification-preferences/notification-preferences.admin.test.ts`, `apps/api/src/modules/help-support/help-support.test.ts`)
- `BR-82a` `PATCH /auth/me` without a token is 401.
- `BR-82b` The edit changes the trimmed name and/or locale only, leaves every other column alone and returns the `GET /auth/me` shape; invalid values are 422.
- `BR-82c` `mobile` or `email` is 403 `FIELD_LOCKED` and a valid name in the same request is not applied; any unknown key is 422 and nothing is applied.
- `BR-82d` One masked audit row with changed field names only, in the same transaction; a no-op writes nothing.
- `BR-82e` A locale outside `en` / `ta` is 422 and changes nothing; both valid locales are accepted.
- `BR-82f` The admin preferences routes are 401 without a token.
- `BR-82g` A farmer cannot set an admin category through the farmer endpoint either (422, nothing stored).
- `BR-82h` Toggling an admin category persists for the caller only and re-enabling restores it; the original five categories are unchanged and admin rows never leak into that list; the database accepts every admin category and rejects an unknown one.
- `BR-82i` Help routes are 401 without a token; the migration seeds no article; the contact channels are `null` until set; with nothing configured the reader gets empty articles and a null contact.
- `BR-82j` Role matrix through the real router: admin roles read published help; farmer, customer and others are 403; only Super Admin and TOHFA Admin write.
- `BR-82k` A new article is a draft invisible to readers until published; reads filter by locale (default `en`) and category, ordered by `sortOrder` then id; an unsupported locale is 422; managers list drafts too.
- `BR-82l` Article text is plain text (HTML-looking markup rejected); PATCH changes only the fields sent; publishing an already published article is a 200 no-op with no second audit row.
- `BR-82m` Create, update, publish, unpublish and contact changes each write one masked audit row (no title, body, phone or e-mail) in the same transaction; a no-op writes none; a null clears a channel.

---

### BR-83 — The warehouse staff roster is warehouse-scoped, soft-deactivated, and masked in audit
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Sub Warehouse backend, modules 11-16 completion, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-staff/`; `warehouse_staff` (`0056_warehouse_staff.sql`) |
| **Scope** | Track 1 |

**Rule.** A staff member belongs to exactly one warehouse and is NOT a user (no login). A row outside the caller's scope is 404, by id and when a warehouse or staff id is used as a read filter for a confined caller. Deactivation is soft (status `INACTIVE`); attendance stays; no hard delete. The phone is personal data: never logged, never in an audit image. Create, update and deactivate each write one masked audit row (ids, staff code `STF-nnnn`, warehouse, status; changed field names) in the same transaction; a no-op `PATCH` or a repeat deactivate writes none. Permissions: reads `admin.staff.list_view` (existing; Sub `own` since 2026-12-11, see below); writes `admin.staff.manage` (new: Super Admin and TOHFA Admin all, Main own, Sub none; a spec gap, contradiction 27). The legacy bank-account, documents and emergency-contact sub-resource READS are gated on `admin.staff.manage` (since 2026-12-11; identical holders to `admin.staff.list_view` for every role except Sub), so the Sub roster grant reaches no full bank account number and no family member's mobile. **Change 2026-12-11 (owner instruction, AWAITING OWNER SIGN-OFF):** the owner decision of 2026-10-11 ("a Sub Warehouse Admin cannot list staff") is overturned so that a Sub Warehouse Admin can take the attendance of its own floor staff: Sub holds `admin.staff.list_view`, `admin.staff.attendance.view` and `admin.staff.attendance.mark` at `own` (its one assigned warehouse; another warehouse's staff is absent from lists and 404 by id or as a filter, BR-84r) and still none of `admin.staff.manage` (create, edit, deactivate, bank, documents, emergency contact stay 403). **Narrowed by the owner decision of 2026-12-16 (the Sub access itself is approved):** a caller without `admin.staff.manage` for the staff member's warehouse sees a staff member's name, designation and attendance ONLY. The roster row and the detail read (`GET /admin/warehouse-staff/{id}`) answer it `WarehouseStaffLimited` = `id`, `fullName`, `designation`: no staff code, warehouse id, phone, joined date, status, timestamps, date of birth, address, ID proof, employment, photo, documents, bank account or emergency contact, not even as an empty or null key. The server builds it with an explicit allow-list (a pick of named fields, never a delete of known ones), so a field added to the internal record can never reach it; the app's hiding of sections is display only. Super Admin, TOHFA Admin and Main keep the full shapes unchanged (BR-84r). Main `own` means all four warehouses (confirmed by the owner 2026-10-11: a Main Warehouse Admin sees all four warehouses); a Main Warehouse Admin with an assigned warehouse is confined to it.

**Failure mode if unenforced.** A Sub Warehouse Admin obtains the staff list through a roster or attendance route, an admin confined to one warehouse sees or edits another warehouse's staff, a staff phone number leaks through logs or audit, or deactivating a person erases their attendance.

**Test contract.** (`apps/api/src/modules/warehouse-staff/warehouse-staff.test.ts`)
- `BR-83a` Create body validation (name, optional phone, status defaults to `ACTIVE`, impossible date, unknown fields).
- `BR-83b` Update body needs at least one field, allows `phone: null`, and is strict.
- `BR-83c` Creating returns an `STF-` code and `ACTIVE` status, makes no user row, and writes one masked `staff.create` audit row.
- `BR-83d` An actor with no warehouse must name one (422), an unknown warehouse is 422, a confined actor naming another warehouse gets 404, a confined actor defaults to its own.
- `BR-83e` An admin confined to one warehouse (a Main admin with an assigned warehouse) lists and reads only that warehouse (another is 404), an unconfined Main and Super Admin see both, and search escapes `LIKE` wildcards.
- `BR-83f` The list pages in name order with a cursor without repeats or skips; a forged cursor is 422.
- `BR-83g` Update changes only the given fields, audits field names only, and replaying the same `PATCH` writes nothing.
- `BR-83h` Deactivation is soft and idempotent (one audit row), the row stays readable as `INACTIVE`, other warehouses see 404, a `PATCH` can reactivate.
- `BR-83i` The database rejects a malformed phone, blank name, unknown status, unknown warehouse and duplicate staff code.
- `BR-83j` Every route is 401 without a token and 403 for farmer, customer and Farmer Admin, as `problem+json`.
- `BR-83k` The role matrix holds through the real router for the roles that keep staff access: Tohfa Admin reads but cannot mark; Main (confined or not) and Super Admin may do everything.
- ~~`BR-83` (one test per route) A Sub Warehouse Admin gets 403 on every staff and attendance route~~ superseded 2026-12-11 by `BR-84r` below: a Sub Warehouse Admin still gets 403 on every staff WRITE and on the bank / documents / emergency-contact reads (both Sub tokens, own warehouse's staff included), `problem+json` `FORBIDDEN` with no staff data, nothing written; a companion test proves the refused and allowed Sub route lists together cover every route the two routers expose.
- `BR-83l` Staff lifecycle over HTTP: create, get, list with filters, patch, deactivate (idempotent), bad input 422 with nothing written.
- `BR-83m` Audit rows of the HTTP writes carry ids and statuses only: no name, phone, designation or note.

---

### BR-84 — Staff attendance is one row per staff per day, with an append-only history
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Sub Warehouse backend, modules 11-16 completion, October 2026 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-staff/`; `staff_attendance`, `staff_attendance_history` and its trigger (`0056_warehouse_staff.sql`, `0057_staff_attendance_history.sql`); `system_config.staff_attendance_max_range_days` |
| **Scope** | Track 1 |

**Rule.** There is one `staff_attendance` row per staff member per Asia/Kolkata day. A re-mark updates it in place, and every creation and real change is copied by a database trigger into the append-only `staff_attendance_history`. Statuses are exactly `PRESENT`, `ABSENT`, `LEAVE` (no half-day in the design). Times are allowed only for `PRESENT`; check-out needs a check-in and cannot precede it. A future day is 422; a deactivated staff member is 409; another warehouse's staff is 404 for an admin confined to one warehouse. A bulk mark (max 200) is all-or-nothing. An identical replay writes no update, history or audit row. Summaries are exact integer counts; a span is capped by `system_config.staff_attendance_max_range_days` (366, an UNCONFIRMED default). Permissions `admin.staff.attendance.view` (Super Admin and TOHFA Admin all, Main own, Sub own) and `admin.staff.attendance.mark` (Super Admin all, TOHFA Admin none, Main own, Sub own) are both new spec gaps (contradiction 27), and so is `admin.staff.attendance.correct` (Super Admin all, Main own; TOHFA Admin, Sub and everyone else none). **Change 2026-12-11 (owner instruction, AWAITING OWNER SIGN-OFF):** the owner decision of 2026-10-11 that Sub is none on both (no attendance access because Sub could not list staff) is overturned. A Sub Warehouse Admin now lists the staff of its OWN warehouse and reads and marks their attendance, confined by the server to its one assigned warehouse (`own` resolves to the assigned warehouse for Sub, and to all four for an unconfined Main): another warehouse's staff is absent from every list, roll call and summary, 404 by id on detail, mark and history and when named as a filter, and a bulk mark naming any of them is refused whole (BR-84r). **What the Sub sees (BR-84r, owner decision 2026-12-16):** name, designation and attendance only. Every attendance read and mark response is decided by `admin.staff.manage` reaching the staff member's warehouse, which the route resolves for the same actor (like `admin.staff.attendance.correct`); without it the server answers allow-list shapes: an attendance row (single mark, bulk `items`, attendance list) is `StaffAttendanceLimited` = `staffId`, `staffName`, `designation`, `workDate`, `status`, `checkIn`, `checkOut`, `note` (no row id, staff code, warehouse, `markedBy` or timestamps); a roll-call row is `staffId`, `staffName`, `designation` and `attendance` {`status`, `checkIn`, `checkOut`, `note`} or null (no staff code, warehouse, staff status or attendance id); a summary row is `staffId`, `staffName`, `designation` and the four counts; a history change is the from/to values, `action` and `createdAt` (no row id, no `changedBy`). Counts, totals, dates and paging are unchanged. Main, Super Admin and TOHFA Admin keep the full shapes. **Today only for Sub (BR-84q):** marking or correcting a day BEFORE today (Asia/Kolkata) additionally needs `admin.staff.attendance.correct`, which the route resolves for the same actor and the service checks before any SQL; without it the request is 403 `ATTENDANCE_PAST_DAY_LOCKED` and nothing is read or written. The rule is a permission in `docs/rbac.json` (so a Super Admin may lift it per role in-app under BR-265, at `own` at most for Sub), not a role name in code. Super Admin and Main keep correcting past days exactly as before; a future day stays 422 for everyone. **No correction for Sub, today included (BR-84t; change 2026-12-11 on the user's instruction "for sub warehouse admin can't do attendance correction in it - remove that in the attendance detail screen", AWAITING OWNER SIGN-OFF):** a CORRECTION is any mark that changes an already-recorded fact of the day: a different status (PRESENT to ABSENT, ABSENT to PRESENT, LEAVE to anything, and so on), or a check-in, check-out or note that is already set being overwritten or cleared. It needs `admin.staff.attendance.correct` reaching the staff member's warehouse; without it the single or bulk mark is 403 `ATTENDANCE_CORRECTION_LOCKED`, decided on the day's row locked for update and before any update, history or audit row (a bulk is refused whole, so "mark the unmarked as present" works only while every entry is unmarked or repeats its mark). NOT a correction, so allowed to every holder of `admin.staff.attendance.mark`: the first mark of the day (PRESENT or ABSENT), filling in a missing check-in or check-out ("Check in now" on a PRESENT row with no times, "Check out now" after the check-in) and a first note. An identical replay stays a no-op for everyone (no update, history or audit row, never a 403). The note is counted as a recorded fact (a decision taken here, the instruction names status and times only: confirm with the owner). Main and Super Admin, who hold the code, correct exactly as before. Main `own` means all four warehouses (confirmed by the owner 2026-10-11: a Main Warehouse Admin sees all four warehouses). No payroll or salary.

**Failure mode if unenforced.** A correction erases what was first recorded, a future or half-written day is accepted, a partial bulk leaves attendance half applied, a Sub Warehouse Admin reads or marks another warehouse's attendance (or rewrites a past day's record), or an admin confined to one warehouse marks another warehouse's staff.

**Test contract.** (`apps/api/src/modules/warehouse-staff/warehouse-staff.test.ts`)
- `BR-84a` The mark body takes exactly `PRESENT`, `ABSENT`, `LEAVE`; times only for a `PRESENT` day; check-out needs a check-in and cannot precede it; bulk needs 1-200 entries with no duplicate staff.
- `BR-84b` The summary query takes a month or a from/to pair (real dates, `from <= to`); the list query is strict.
- `BR-84c` Marking creates one row, one history `CREATED` row and one masked audit row; a re-mark updates in place (still one row), keeps both values in history and updates `marked_by`.
- `BR-84d` Replaying the same mark writes no update, history or audit row.
- `BR-84e` The history table is append-only (`UPDATE`, `DELETE` and `TRUNCATE` refused); a direct `UPDATE` of an attendance row still leaves a history row.
- `BR-84f` A future day is 422 and writes nothing; "today" is the Asia/Kolkata date.
- `BR-84g` A deactivated staff member cannot be marked (409); another warehouse's staff is 404 for an admin confined to one warehouse and markable by an unconfined Main.
- `BR-84h` The summary arithmetic is exact (per-status counts, marked = sum, unmarked days not counted, totals add up across staff).
- `BR-84i` Summary and list ranges are capped by `staff_attendance_max_range_days`, read from the database.
- `BR-84j` A bulk mark is all-or-nothing (rows, history and audit roll back together) and reports created, updated and unchanged.
- `BR-84k` The roll call lists active staff with their mark or null, counts every bucket, and is confined to the warehouse of an admin assigned to one.
- `BR-84l` The attendance list filters by staff, status and date, counts every matching row, pages newest day first without repeats, and 404s on another warehouse's staff.
- `BR-84m` The database enforces one row per staff per day, times only for `PRESENT`, check-out after check-in, and an attendance warehouse matching the staff member's.
- `BR-84n` A Main admin confined to one warehouse marks its own warehouse (201, then 200 on replay and correction); another warehouse's staff is 404 on mark, bulk, history and filters; an unconfined Main reaches both.
- `BR-84o` Bad attendance input is 422 and writes nothing (`HALF_DAY`, times on an absent day, future or impossible date, duplicate in bulk, invalid cursor or range).
- `BR-84p` Bulk, roll call, summary and list answer with their documented shapes for a Main admin confined to one warehouse, and a bulk request is applied entirely or not at all.
- `BR-84q` (2026-12-11) Without `admin.staff.attendance.correct` a past day is 403 `ATTENDANCE_PAST_DAY_LOCKED` for a single and a bulk mark, before any SQL (mocked repo) and with nothing written (database, real router); a scope for another permission does not unlock it; a future day stays 422; a Sub Warehouse Admin marks and replays TODAY (its correction of today is BR-84t since 2026-12-11) and since 2026-12-16 reads back name, designation and attendance only: its `GET /admin/warehouse-staff/{id}` is exactly `{id, fullName, designation}` with no bank, IFSC, emergency, document, date-of-birth, address or phone key at any depth (deep-key denylist; mocked repo `warehouse-staff.test.ts` "BR-84q: Sub gets name, designation and attendance only", and through the real router for detail, roster, roll call, list, summary, history, single and bulk mark); Main and Super Admin still mark and correct past days; the grant follows `docs/rbac.json` (Super all, Main own, Sub and TOHFA none); and under BR-265 the Sub staff grants can never be raised to `all` and the correction can be added for Sub at `own` only (`src/rbac/grantOverrides.test.ts`).
- `BR-84r` (2026-12-11) A Sub Warehouse Admin lists, reads and marks its own warehouse only: another warehouse's staff is absent from the roster, roll call, attendance list and summary, 404 on detail, mark, history and as a staff or warehouse filter, and a bulk mark naming one of them writes nothing (service and real router, both Sub tokens); it still gets 403 on every staff write and on the bank / documents / emergency-contact reads. Since 2026-12-16 (mocked repo, "BR-84r limited staff view"): without `admin.staff.manage` the roster rows and detail are `WarehouseStaffLimited`, the roll call, attendance list, summary and per-staff history rows are their limited allow-list shapes (field lists in the rule above) with no denylisted key or personal value at any depth; a scope for another permission, or a manage grant not reaching the warehouse, does not unlock the full shape; Main and Super Admin (holding `admin.staff.manage`) still get every full shape exactly as before; the limited zod schemas are `.strict()` (an extra key fails them).
- `BR-84t` (2026-12-11, user instruction, awaiting owner sign-off) Without `admin.staff.attendance.correct` a correction of TODAY is 403 `ATTENDANCE_CORRECTION_LOCKED` with nothing written (no update, history or audit row): a changed status (every pair of PRESENT, ABSENT, LEAVE), an overwritten or cleared check-in or check-out, an overwritten or cleared note, and a bulk with one such entry (refused whole, its unmarked entries not kept); a Sub Warehouse Admin still first-marks (PRESENT, ABSENT, with or without a check-in), checks in on a PRESENT row with no times, checks out after the check-in and adds a first note; an identical replay (single and bulk) is a 200 no-op; a scope for another permission, or a correction grant not reaching the staff member's warehouse, does not unlock it; Main and Super Admin still correct today. Since 2026-12-16 a Sub's single and bulk mark RESPONSE is `StaffAttendanceLimited` (BR-84r; marking itself unchanged). Tested with a mocked repo, against the database and through the real router (`warehouse-staff.test.ts`, "BR-84t"). Mobile (`staff_sub_warehouse_br84.test.ts`, "BR-84t"): `canCorrectAttendance` and `attendanceActionsFor` offer a holder of mark without correct only the first Present / Absent of an unmarked day, "Check in now" on a PRESENT row with no times and "Check out now" after the check-in, never a status change or the Attendance Correction entry, and show the read-only hint on a marked record; `ATTENDANCE_CORRECTION_LOCKED` has an English and a Tamil message.
- `BR-84s` (2026-12-11, mobile display only; the server rules are BR-84q and BR-84r) The admin app's staff module for a Sub Warehouse Admin shows no admin-account rows (they need `admin.staff.manage`), no Add / Edit / Deactivate staff and no Roles / Assign Access shortcuts. Mobile tests (`apps/mobile/src/roles/admin/tests/staff_sub_warehouse_br84.test.ts`, `availability.test.ts`, `mappers_staffAttendance.test.ts`, `staff_accounts_merge.test.ts`) reuse the ids: `BR-84r` a Sub sees the Staff menu row and is locked to its own warehouse; `BR-84q` it can mark today but a past day is locked, and `ATTENDANCE_PAST_DAY_LOCKED` has an English and a Tamil message; `BR-84s` as above. Since 2026-12-16 (`staff_sub_limited_view.test.ts`, "BR-84r"): the app types the limited shapes, its mappers invent no field for a limited row, and the staff detail shows a section only when the user holds `admin.staff.manage` AND the response carries its data, so a Sub sees no empty bank, contact, emergency, document, personal or employment section.

---

### BR-85 — Direct and Market sales are allowed for the Sub Warehouse Admin (amends BR-15)
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decisions 2026-10-11, D1, D2, D5; Sub Warehouse modules 6-7 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/sales/`; `orders.channel` (`DIRECT` added), `sales.*` permissions |
| **Scope** | Track 1 |

**Rule.** A Sub Warehouse Admin (scope `own`) may create `DIRECT` (at-counter) and `MARKET` (live market day) sales through `POST /v1/admin/sales` (Owner decision 2026-10-11, D1, D2). Super Admin and TOHFA Admin hold `sales.sale.create` at `all`; Main Warehouse Admin holds `none` on `sales.sale.create` and `payment.record` and `own` on the `*.view` sales codes; Farmer Admin, Farmer and Customer hold `none`. A sale is inserted already complete: `status = PICKED_UP`, `payment_status = PAID`, `completed_at` set, with no new status enum value (Owner decision 2026-10-11, D5); the one exception is UPI (BR-94). Horeca and B2B sale creation stays 501 (BR-13, BR-15b) with `SALE_CHANNEL_NOT_SUPPORTED` if no existing not-implemented code applies; read-only `GET /sales/horeca` and `GET /sales/b2b` are allowed (`sales.horeca.view`, `sales.b2b.view`). A sale is always made at the warehouse of the acting scope; a Sub Warehouse Admin cannot sell for another warehouse.

**Failure mode if unenforced.** Counter and market revenue is recorded as Online or not at all, a Sub admin sells from another warehouse, or Horeca/B2B orders are silently created as retail sales.

**Test contract.**
- `BR-85a` `orders.channel` accepts `DIRECT` and `MARKET` (plus the existing values) and refuses any other string at the database level.
- `BR-85b` Permission matrix on `POST /sales`: no token 401; FARMER, FARMER_ADMIN, CUSTOMER 403; MAIN_WH_ADMIN 403 (`none`); SUB_WH_ADMIN, TOHFA_ADMIN, SUPER_ADMIN reach the handler. The same matrix holds for `POST /sales/quote`, `GET /sales/products` and `GET /sales/customers/lookup`.
- `BR-85c` Permission matrix on the read routes: `GET /sales`, `/sales/{id}`, `/sales/summary`, `/sales/market-day`, `/sales/horeca`, `/sales/b2b` return 401 without a token, 403 for FARMER, FARMER_ADMIN, CUSTOMER, and 200 for SUB_WH_ADMIN and MAIN_WH_ADMIN (`own`), TOHFA_ADMIN and SUPER_ADMIN (`all`).
- `BR-85d` A sale created with channel `DIRECT` or `MARKET` is inserted `PICKED_UP` / `PAID` with `completed_at` set, in the same statement, and the `order_status_history` row exists (append-only, BR-17 family).
- `BR-85e` Creating a sale with channel `horeca` or `b2b` is refused 501 (`SALE_CHANNEL_NOT_SUPPORTED`, or the existing not-implemented code), and nothing is written to `orders`, `stock_ledger` or `sale_payments`.
- `BR-85f` A Sub Warehouse Admin's sale is stamped with their own warehouse; a `warehouse_id` in the body that is not theirs is ignored or refused 404, never accepted (cross-scope is not 403).
- `BR-85g` `payment.record` is checked in the service: a caller with `sales.sale.create` but not `payment.record` is refused 403 before any write.
- `BR-85h` `GET /sales/horeca` and `GET /sales/b2b` are read-only: no mutating verb exists for them (405/404), and their responses obey BR-90.
- `BR-85i` (derived, review of 2026-10-12) A DIRECT or MARKET counter sale stays at the warehouse that made it: `POST /admin/orders/{id}/assign-warehouse` on one (in particular a UPI sale still `PENDING_PAYMENT`, whose items already name that warehouse's batches) is 409 `COUNTER_SALE_NOT_REASSIGNABLE` and writes nothing.
- `BR-85j` (derived, review of 2026-10-13) `POST /admin/orders/{id}/assign-warehouse` decides on the order row locked with `SELECT ... FOR UPDATE` inside its transaction (existence, scope, channel and status are all checked on that locked row). A pack or cancel that commits while the reassign waits makes it 409 `INVALID_STATE_TRANSITION`, and the order keeps its status and warehouse. An order-status update (`updateOrderStatus`, used by assign-warehouse, pack, dispatch and verify-otp) that matches no row appends no `order_status_history` row and is 409 `CONFLICT`, rolling back the audit row.

---

### BR-86 — A sale has exactly one customer identity; walk-ins cannot pay by wallet
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decision 2026-10-11, D4 |
| **Status** | DERIVED |
| **Layer** | Server-side, `sales` service; database CHECK on `orders` (`customer_id`, `walk_in_name`, `walk_in_mobile`) |
| **Scope** | Track 1 |

**Rule.** `orders.customer_id` becomes nullable and `orders` gains `walk_in_name` and `walk_in_mobile`. A CHECK constraint requires exactly one identity: `customer_id IS NOT NULL XOR walk_in_name IS NOT NULL` (Owner decision 2026-10-11, D4). A walk-in sale cannot be paid by `WALLET`: 422 `WALKIN_WALLET_NOT_ALLOWED`, nothing written. Online orders keep a non-null `customer_id`. A walk-in is not a customer record and is not listed in BR-91.

**Failure mode if unenforced.** An order with no buyer or two buyers, a wallet debit with no wallet to debit, or a walk-in silently attached to a real customer.

**Test contract.**
- `BR-86a` (DB level) Inserting an order with both `customer_id` and `walk_in_name` fails the CHECK; inserting one with neither fails the CHECK; inserting exactly one succeeds. `walk_in_mobile` without `walk_in_name` fails.
- `BR-86b` An existing Online order (customer set, walk-in columns null) still satisfies the CHECK after migration (no data loss on backfill).
- `BR-86c` `POST /sales` with a walk-in and `payment_method = WALLET` is 422 `WALKIN_WALLET_NOT_ALLOWED` as `problem+json`; no `orders`, `order_items`, `stock_ledger`, `wallet_transactions` or `sale_payments` row is written, and one `sale_attempts` row records the failure (BR-87).
- `BR-86d` A walk-in may pay by CASH, UPI and CARD (201, `PAID`; UPI pending per BR-94).
- `BR-86e` A body with both a customer reference and a walk-in name, or neither, is 422 and writes nothing.
- `BR-86f` A walk-in sale never touches any `wallets` row (balance and ledger unchanged).

---

### BR-87 — A sale is one atomic transaction; confirmation only after commit
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decisions 2026-10-11, D5, D6 |
| **Status** | DERIVED |
| **Layer** | Server-side, `sales` service (one transaction through `Executor`); `sale_attempts` table |
| **Scope** | Track 1 |

**Rule.** Payment, order, order items, the `SALE` rows in `stock_ledger`, the invoice (number from the gap-free counter, BR-98) and the `audit_log` row are written in one database transaction (Owner decision 2026-10-11, D5, D6). If any step fails, all roll back. The success response (and any notification or event) is emitted only after the commit. Every failed attempt is recorded in `sale_attempts` through a separate write that does not join the rolled-back transaction. `sale_attempts` is append-only at the database level (UPDATE and DELETE rejected, as for the other ledgers).

**Failure mode if unenforced.** Stock decremented with no order, an order with no payment, a customer told "paid" for a sale that rolled back, or failed attempts that leave no trace for reconciliation.

**Test contract.**
- `BR-87a` A forced failure after the stock ledger write (for example in the invoice step) leaves no `orders`, `order_items`, `stock_ledger`, `sale_payments`, `wallet_transactions`, invoice or `audit_log` sale row, and the invoice counter is not advanced (no gap).
- `BR-87b` On that failure exactly one `sale_attempts` row is written, with the reason code, actor, warehouse and request correlation id, and no secret or full mobile number.
- `BR-87c` (DB level) `UPDATE`, `DELETE` and `TRUNCATE` on `sale_attempts` are refused.
- `BR-87d` A successful sale writes exactly one audit row inside the same transaction, carrying ids and amounts only (no customer name, no mobile).
- `BR-87e` The 201 response and any event or notification are produced after commit: a test that fails the commit sees no event emitted and a 5xx `problem+json`, never a success body.
- `BR-87f` Rollback restores the stock: `inventory_batches.qty_available` is unchanged after a failed sale.
- `BR-87g` Two concurrent sales for the last unit of a batch: one succeeds and one gets 409 `SALE_STOCK_CHANGED`; available quantity never goes negative.
- `BR-87h` Concurrent sales draw invoice numbers with no collision and no gap: N parallel sales produce N distinct consecutive numbers, and a rolled-back sale does not consume one.

---

### BR-88 — A wallet debit for a sale is backend-only and idempotent
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decision 2026-10-11, D6; extends BR-17 and CLAUDE.md §2.4 |
| **Status** | DERIVED |
| **Layer** | Server-side, `sales` service and wallet ledger; `Idempotency-Key` header |
| **Scope** | Track 1 |

**Rule.** When a sale is paid by `WALLET`, the debit is created by the backend inside the sale transaction (BR-87) as an append-only `wallet_transactions` row; no client, and no endpoint other than `POST /sales`, can debit a wallet for a sale (Owner decision 2026-10-11, D6). `POST /sales` and `POST /sales/{id}/payments/upi/confirm` require an `Idempotency-Key`; replaying a key returns the original response and moves money once. The same key with a different body is refused 422/409 per the existing idempotency contract. A wallet with insufficient balance is refused with the existing insufficient-balance error and writes nothing but a `sale_attempts` row.

**Failure mode if unenforced.** A retry on a flaky counter connection debits the customer twice.

**Test contract.**
- `BR-88a` `POST /sales` without `Idempotency-Key` is 400/422 `problem+json` and writes nothing.
- `BR-88b` Replaying the same key and body returns the same order id and amounts, and `wallet_transactions` holds exactly one debit for that sale; the wallet balance moved once, in integer paise.
- `BR-88c` Replaying the same key with a different body is refused and moves no money.
- `BR-88d` Concurrent requests with the same key move money once (one 201, the other the replayed response).
- `BR-88e` Insufficient wallet balance is refused; balance and ledger unchanged; one `sale_attempts` row.
- `BR-88f` No route other than `POST /sales` writes a sale debit; `wallet_transactions` accepts no UPDATE or DELETE (CLAUDE.md §2.3) and `wallets.balance` equals the sum of its ledger after the sale.
- `BR-88g` The UPI confirm endpoint is idempotent: confirming twice (same or new key) on a sale already confirmed does not create a second `sale_payments` row or a second stock or invoice effect.
- `BR-88h` (derived, review of 2026-10-12) A sale key replayed after the 24-hour idempotency retention, when its sale already exists (`sale_payments.idempotency_key` is kept for ever), is 409 `IDEMPOTENCY_KEY_REUSED`, never a 500, and writes nothing.

---

### BR-89 — Stock and price are re-validated at quote and again at create
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decision 2026-10-11, D2; reuses the BR-07 price ceiling |
| **Status** | DERIVED |
| **Layer** | Server-side, `sales` service; `POST /sales/quote`, `POST /sales` |
| **Scope** | Track 1 |

**Rule.** `POST /sales/quote` checks stock and price and returns the priced lines and total. `POST /sales` re-checks both inside the sale transaction using the same code path; nothing the client sends (price, total) is trusted. If stock has dropped below the requested quantity since the quote: 409 `SALE_STOCK_CHANGED`. If the price differs from the quote the client echoed: 409 `SALE_PRICE_CHANGED`. Both are `problem+json`, write nothing except a `sale_attempts` row, and return the fresh values so the screen can re-confirm (Owner decision 2026-10-11, D2).

**Failure mode if unenforced.** A counter sale at a stale price, or a sale of stock another counter just sold.

**Test contract.**
- `BR-89a` A quote for a quantity above available stock is refused with the stock error; a valid quote returns integer-paise lines and total.
- `BR-89b` Reducing stock between quote and create returns 409 `SALE_STOCK_CHANGED`; no ledger, order or payment row is written; a `sale_attempts` row is.
- `BR-89c` Changing the price between quote and create returns 409 `SALE_PRICE_CHANGED` with the same rollback and logging.
- `BR-89d` A client-supplied total or unit price in the `POST /sales` body that disagrees with the server computation is ignored or refused, never stored.
- `BR-89e` A sale never uses a batch that is not `ACTIVE`, or an expired one, or a quarantined/rejected GRN batch (stock lifecycle rules).
- `BR-89f` Quote writes nothing (no order, no ledger, no `sale_attempts` row for a successful quote).

---

### BR-90 — No farm identity in any sale response or quote
| | |
|---|---|
| **Source** | Derived rule (not client-signed): extends BR-16 and CLAUDE.md §2.5 to the Sub Warehouse sales surface; owner decision 2026-10-11, D11 |
| **Status** | DERIVED |
| **Layer** | Server-side, `sales` serializers (allow-list, not deny-list) |
| **Scope** | Track 1 |

**Rule.** Quote, product list, sale, sale history, sale detail, market-day, Horeca and B2B read responses are built by an allow-list serializer. No `farmerId`, farmer name, farm name, village, GPS, FMB or photo-with-farm-identity key may appear at any depth, including nested `items[]`, batch and invoice objects. Products are shown by grade, certification badges and TOHFA branding only. The invoice seller is TOHFA (BR-16b).

**Failure mode if unenforced.** A Sub Warehouse staff member, or a printed counter receipt, exposes the farmer to the customer and defeats the aggregator model.

**Test contract.**
- `BR-90a` Responses of `GET /sales/products`, `POST /sales/quote`, `POST /sales`, `GET /sales`, `GET /sales/{id}` and the market-day, Horeca and B2B reads contain no key from the farmer-identity list, asserted recursively over the whole JSON including nested `items`.
- `BR-90b` Adding a field to the internal order-item or batch model does not appear in any sale response (allow-list check: the serialized key set equals the documented key set).
- `BR-90c` The receipt/invoice for a sale names TOHFA as seller and carries no farmer data.
- `BR-90d` A sale-line `lot` or batch label shown to the counter is TOHFA's own code, not one that encodes a farmer id.

---

### BR-91 — Customer scope for the Sub Warehouse Admin
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decision 2026-10-11, D8; extends BR-30 |
| **Status** | DERIVED |
| **Layer** | Server-side, `customers` service and repo (scope predicate in SQL); `customer.*` permissions |
| **Scope** | Track 1 |

**Rule.** For an actor whose resolved scope is `own`, a customer is visible if and only if the customer has an order or a top-up at that actor's warehouse, or `preferred_warehouse_id` equals it (Owner decision 2026-10-11, D8). Anything else is an empty list on list routes and 404 on `/customers/{customerId}` and every sub-resource, never 403 (BR-30, `requirePermission.ts`). Scope `all` sees every customer. The same predicate applies to the customer sub-routes (purchases, orders, wallet, issues, support tickets) so a guessed id does not leak existence. Customer list summary counts (`total`, `active`, `new`, `individual`, `business`) and customer dashboard totals/trends (`GET /admin/customers/dashboard`) are computed over the visible set only (`individual` = `RETAIL`, `business` = `B2B` + `HORECA`, `recentOrders` confined to caller's warehouses for `own`). "Active" uses the window of BR-98.

**Exception, the cash top-up lookup (BR-91i, spec gap 2026-10-14).** `GET /admin/wallets/cash-topup/customers/lookup` (`wallet.cash_topup.process`) does NOT apply this predicate. A customer's first top-up at a warehouse would otherwise be impossible to start: the successful top-up is what makes them visible, and the lookup that precedes it required them to be visible already. The exception is kept narrow: exact mobile (last 10 digits) or exact customer code only, no name or partial search; the response is the sales counter allow-list (`SaleCustomerMatch`: id, code, name, masked mobile, wallet balance). The customer list, detail, sub-routes and the sales counter lookup (`/admin/sales/customers/lookup`) keep the predicate.

**Failure mode if unenforced.** A Sub admin reads another warehouse's customers, or learns by a 403 which customer ids exist.

**Test contract.**
- `BR-91a` Permission matrix on `GET /customers` and `/customers/{id}`: 401 without a token; 403 for FARMER, FARMER_ADMIN, CUSTOMER; 200 for SUB_WH_ADMIN and MAIN_WH_ADMIN (`own`), TOHFA_ADMIN and SUPER_ADMIN (`all`). The sub-routes use their own codes (`customer.purchase_history.view`, `customer.wallet.view`, `customer.issues.view`, `customer.support_history.view`) with the same matrix.
- `BR-91b` A customer with an order at the admin's warehouse is visible; one with only a top-up there is visible; one whose `preferred_warehouse_id` is the warehouse is visible; one with none of these is absent from the list.
- `BR-91c` For a customer outside the scope, `GET /customers/{id}` and each of the nine sub-routes return 404 `problem+json`, never 403, with the same body as for a nonexistent id.
- `BR-91d` The list filters (`q`, `status`) and pagination cannot widen the scope: a `q` that matches an out-of-scope customer returns an empty page.
- `BR-91e` `summary.total`, `summary.active` and `summary.new` count only in-scope customers and equal the sum of the visible rows over all pages.
- `BR-91f` A customer later placing an order at the warehouse becomes visible; the scope is evaluated per request, not cached on the token.
- `BR-91g` The sub-resources never return rows from another warehouse's orders for an in-scope customer unless the actor's scope covers them (purchases and orders are confined to the warehouse for `own`).
- `BR-91h` Issues (`GET /customers/{customerId}/issues`, from `return_requests`, which has no number column) carry derived values, pinned by test: `reference` = `RET-` + the first 8 hex characters of the request id, upper-cased (a display label, not unique, never a key); `refundAmount` = sum of `unit_price * accepted_qty` over the request's items, rounded to 2 decimals, and ABSENT until an inspection recorded an accepted quantity; `resolvedAt` = the earliest status-history row to `REJECTED` or `REFUNDED`, null while open.
- `BR-91i` A customer with no order, no top-up and no `preferred_warehouse_id` at warehouse X is returned by `GET /admin/wallets/cash-topup/customers/lookup` to a SUB_WH_ADMIN of X by exact mobile and by exact code, with the mobile masked; the same customer is still an empty result on `GET /admin/sales/customers/lookup` for that admin. A `q` (or no parameter, or both) is 422. The route is 200/422 for MAIN_WH_ADMIN and SUB_WH_ADMIN (no 403 for Main), 403 for FARMER_ADMIN, FARMER and CUSTOMER, 401 anonymous.

---

### BR-92 — Own-scope actors see masked customer PII
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decision 2026-10-11, D9; narrows BR-64d for list/detail only |
| **Status** | DERIVED |
| **Layer** | Server-side, `customers` serializer driven by the resolved scope, not by a role check |
| **Scope** | Track 1 |

**Rule.** An actor holding a customer permission at scope `own` (the Sub Warehouse Admin; Main Warehouse Admin when `own`) receives only the customer name, the mobile masked to its last four digits (for example `******1234`) and the customer code. Full mobile, e-mail and address are never returned to them in any customers route or any nested object (Owner decision 2026-10-11, D9). Scope `all` actors receive the unmasked values. Masking is selected by the scope the permission resolved to, so a future role inherits it with no code change (CLAUDE.md §2.1). D9 overrules BR-64d only for the customer list and detail; the customers report keeps its own rule (BR-64d). Walk-in mobiles shown in sale history are masked the same way for `own`.

**Failure mode if unenforced.** A Sub admin exports a warehouse's customers with full phone numbers and addresses.

**Test contract.**
- `BR-92a` For an `own`-scope actor the list, detail, and every sub-resource response contain no full mobile (no run of more than four consecutive digits from the stored number), no `email`, no address key, asserted recursively.
- `BR-92b` The masked mobile equals `*` repeated to the original length followed by the last four digits (or the documented fixed mask), and the code and name are present.
- `BR-92c` For an `all`-scope actor (SUPER_ADMIN, TOHFA_ADMIN) the same routes return the full fields.
- `BR-92d` Masking follows the scope: the test grants `own` to a role through the permission fixture and sees masking with no change to the handler (no `user.role ===` branch exists in the serializer).
- `BR-92e` A mobile shorter than four digits is masked fully without error.
- `BR-92f` D9 does not alter the customers report: the BR-64d test still passes unchanged.
- `BR-92g` `GET /sales/customers/lookup` by mobile for an `own` actor returns the masked mobile only, and a lookup that matches no in-scope customer is an empty result, not 403.
- `BR-92h` The customer list `q` is trimmed and must then be 1 to 100 characters (else 422). It matches name or customer code for every actor; it matches the mobile only for an `all` (unmasked) actor and only when `q` holds at least 3 digits (non-digits stripped, substring of the stored mobile's digits). An `own` actor searching by mobile digits gets an empty page, so a masked number cannot be recovered through the filter.

---

### BR-93 — The Sub Warehouse Admin's customer wallet view is read-only
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decision 2026-10-11, D10; related to open contradiction 6 |
| **Status** | DERIVED |
| **Layer** | Server-side, `customers` routes; `customer.wallet.view` |
| **Scope** | Track 1 |

**Rule.** `GET /customers/{customerId}/wallet` (summary), `/wallet/transactions` and `/wallet/transactions/{txnId}` are the only wallet routes under `/customers`, and they are GET-only (Owner decision 2026-10-11, D10). No credit, debit, adjustment or top-up route exists for the Sub Warehouse Admin through this surface. The same scope and masking rules as BR-91 and BR-92 apply. Amounts are integer-paise `Money` strings. A transaction id belonging to a different customer is 404.

**Failure mode if unenforced.** A Sub admin moves a customer's money through a "view" screen.

**Test contract.**
- `BR-93a` POST, PUT, PATCH and DELETE on each of the three wallet paths return 404 or 405 for SUB_WH_ADMIN and write nothing.
- `BR-93b` Permission matrix on the three GET routes: 401 without a token; 403 for FARMER, FARMER_ADMIN, CUSTOMER; 200 for SUB_WH_ADMIN, MAIN_WH_ADMIN, TOHFA_ADMIN, SUPER_ADMIN.
- `BR-93c` An out-of-scope customer's wallet, transactions and a transaction detail are 404, never 403 (BR-91c).
- `BR-93d` `GET /wallet/transactions/{txnId}` with a transaction that belongs to another customer is 404.
- `BR-93e` The wallet summary balance equals the sum of that customer's ledger rows exactly, in integer paise; no float anywhere in the response.
- `BR-93f` The three GETs write no row and no audit entry beyond access logging; the route list for `/customers` contains no wallet write (route-table assertion).

---

### BR-94 — Payment methods: UPI is pending then confirmed, CARD needs a reference, CASH computes change
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decision 2026-10-11, D6 |
| **Status** | DERIVED |
| **Layer** | Server-side, `sales` service; `sale_payments`; `POST /sales/{id}/payments/upi/confirm` (`payment.record`) |
| **Scope** | Track 1 |

**Rule.** `CASH` and `WALLET` are confirmed by the server in the sale transaction. `CASH` requires `amount_received >= total` (else 422 `PAYMENT_AMOUNT_INSUFFICIENT`) and the response carries `change = amount_received - total` in paise. `CARD` is a manual entry and requires a non-empty reference (422 on a missing or blank reference); no card number is stored. `UPI` goes through the existing gateway: the sale is inserted with `payment_status` pending and `status` not yet `PICKED_UP`, no stock effect is visible as a completed sale, and it is completed only by `POST /sales/{saleId}/payments/upi/confirm`, which verifies the gateway result and then performs the BR-87 completion in one transaction (Owner decision 2026-10-11, D6). Acting on a sale whose UPI is unconfirmed (for example confirming a different method, or any follow-on action that needs a paid sale) is 409 `PAYMENT_PENDING`.

**Failure mode if unenforced.** A UPI sale counted as revenue before the money arrives, a short cash payment accepted, or a card sale with no trace to reconcile against.

**Test contract.**
- `BR-94a` CASH with `amount_received` below the total is 422 `PAYMENT_AMOUNT_INSUFFICIENT`, nothing written but a `sale_attempts` row; equal to the total gives `change = 0`.
- `BR-94b` CASH change is exact integer paise: total 12 345 paise, received 20 000 gives change 7 655 (no float, no rounding).
- `BR-94c` CARD without a reference, or with a blank one, is 422 and writes nothing; with a reference the reference is stored in `sale_payments` and the sale is `PAID`.
- `BR-94d` UPI creates the sale pending: `payment_status` is not `PAID`, `status` is not `PICKED_UP`, `completed_at` is null, and the dashboard (BR-96) does not count it.
- `BR-94e` UPI confirm after a successful gateway result completes the sale (`PAID`, `PICKED_UP`, `completed_at` set), writes the `SALE` stock ledger rows, the invoice and the audit row in one transaction; replaying the confirm moves nothing again (BR-88g).
- `BR-94f` UPI confirm with a failed or unverified gateway result leaves the sale pending (no stock, no invoice, no revenue) and returns the gateway error; the attempt is logged.
- `BR-94g` Acting on an unconfirmed UPI sale (for example cancelling as paid, issuing its invoice) is 409 `PAYMENT_PENDING`.
- `BR-94h` `POST /sales/{id}/payments/upi/confirm` permission matrix: 401 without a token; 403 for MAIN_WH_ADMIN (`none` on `payment.record`), FARMER, FARMER_ADMIN, CUSTOMER; SUB_WH_ADMIN, TOHFA_ADMIN and SUPER_ADMIN reach the handler; a sale at another warehouse is 404 for SUB_WH_ADMIN, never 403.
- `BR-94i` The reserved stock of a pending UPI sale is released or expires per the existing hold rule when the gateway times out; no negative balance results.
- `BR-94j` Every `sale_payments` row is written once and never updated except through its documented state change; the payment amounts sum exactly to the order total.
- `BR-94k` (derived, review of 2026-10-12) One UPI payment confirms one sale: confirming a second sale with a `upiTxnRef` that already confirmed another is 409 `CONFLICT` with `meta.reason = UPI_TXN_REF_ALREADY_USED`, and that sale stays pending (no stock, invoice or revenue). Enforced by the partial unique index `uq_sale_payments_upi_txn_ref` (migration 0067); the gateway payment carries no reference to our sale, so the reference itself is the binding.
- `BR-94l` (derived, review of 2026-10-13) Every UPI cancel (the stock-conflict cancel inside the confirm, `POST /sales/{id}/cancel`, and the expiry job) decides on the sale row locked with `SELECT ... FOR UPDATE` inside the transaction that writes the cancel, never on an earlier unlocked read. If the locked sale is no longer `PENDING_PAYMENT` with a `PENDING` UPI payment (another request confirmed, cancelled or refunded it), or the conditional order or payment UPDATE changes no row, the action is 409 `CONFLICT` with `meta.reason = SALE_STATE_CHANGED` and writes nothing: no `order_status_history` row, no audit row, and no gateway refund. The automatic refund (`sales.upi_refund_mode = auto`) is only attempted after this request's cancel committed; if the payment is then no longer `REFUND_DUE` when the refund is recorded, it is not reported `REFUNDED` and no refund audit row is written.
- `BR-94m` (derived, review of 2026-10-13) `POST /sales/{id}/cancel` is gated by its own code `sales.sale.cancel` (same grants as `sales.sale.create`): 401 without a token; 403 for MAIN_WH_ADMIN, FARMER, FARMER_ADMIN and CUSTOMER; SUB_WH_ADMIN (own warehouse), TOHFA_ADMIN and SUPER_ADMIN reach the handler; a sale at another warehouse is 404 for SUB_WH_ADMIN, never 403. Cancelling a UPI sale that is already paid or picked up is 409 `CONFLICT` and changes nothing.
- `BR-94n` (derived, review of 2026-10-13) A UPI confirm that hits a stock conflict with a `upiTxnRef` already bound to another sale's payment (BR-94k) is 409 `CONFLICT` with `meta.reason = UPI_TXN_REF_ALREADY_USED`, never a 500 from the unique index of migration 0067 raised inside the cancel transaction. The cancel rolls back: the sale stays `PENDING_PAYMENT` with a `PENDING` payment, no `order_status_history` or audit row is written, and no gateway refund is attempted (the payment is not proven to be this sale's money).
- `BR-94o` (derived, review of 2026-10-13; default UNCONFIRMED, pending business decision) `system_config.sales.upi_pending_expiry_minutes` is the window after which an unconfirmed UPI DIRECT/MARKET sale is expired by `expirePendingUpi`. It is read on every sweep, never a literal in the service. Migration 0068 seeds it JSON `null`, which disables expiry; `null`, a missing row, zero, a negative or non-whole number, or a non-numeric string also disable it (the sweep cancels nothing). A positive whole number of minutes (a JSON number, or a numeric string) is passed as the window to the sweep. Test: `BR-94o: sales.upi_pending_expiry_minutes disables expiry unless it is a positive whole number, and the window passed to the sweep is the configured one`.
- `BR-94p` (derived, review of 2026-10-13; default UNCONFIRMED, pending business decision) `system_config.sales.upi_refund_mode` decides what happens to a captured UPI payment whose sale the stock-conflict cancel (BR-94i) cancelled. Migration 0068 seeds `"manual"`: the payment stays `REFUND_DUE` for a person and no money moves automatically. Only the exact value `"auto"` asks the gateway to refund once (BR-94l); any other value, a missing row, or a different case (`"AUTO"`) is manual. Test: `BR-94p: sales.upi_refund_mode refunds through the gateway only when it is exactly "auto"; any other value is manual (REFUND_DUE kept, no gateway call)`.
- `BR-94q` (derived, review of 2026-10-13, owner choice "option (b)") A pending UPI payment is never marked `FAILED` by `POST /sales/{id}/cancel` while the gateway reports its reference captured. The counter collects UPI outside a gateway order, so sale create makes no gateway call and has no reference; the earliest point a reference exists is the confirm request. (1) When the confirm's gateway check verifies the reference (captured, for the sale amount), the reference is written to the still-`PENDING` `sale_payments` row at once, in its own statement before the confirm transaction, so a confirm transaction that then rolls back (lost connection, crash, failed invoice step) cannot lose it. An unverified reference is never written (it could be another sale's in-flight payment and would hold the 0067 unique index against that sale). A reference already bound to another sale's payment is 409 `CONFLICT` with `meta.reason = UPI_TXN_REF_ALREADY_USED`, no transaction opens, and the attempt is logged without the reference. No audit row is written for this step (the payment's state does not change; the confirm's `payment.record` audit row records the outcome). (2) The manual cancel, when the sale is still `PENDING_PAYMENT` with a `PENDING` UPI payment that carries a reference, asks the gateway through the same verifier as the confirm, before opening its transaction. Captured is 409 `CONFLICT` with `meta.reason = UPI_PAYMENT_CAPTURED`: nothing is written, and the way forward is the confirm (which completes the sale, or on a stock conflict cancels it with the payment `REFUND_DUE`, BR-94i). Not captured cancels as before (`CANCELLED`, payment `FAILED`). No reference at all asks no gateway and cancels as before: nothing was ever verified as paid. A reference that appears on the locked row after the gateway check (not the one checked) is 409 `CONFLICT` with `meta.reason = SALE_STATE_CHANGED` and writes nothing (BR-94l). Known limit: the shared verifier answers "not captured" when the gateway call itself fails, so an unreachable gateway does not block the cancel. The expiry job (`expirePendingUpi`, BR-94o) does not yet ask the gateway. Note: migration 0067's header says a `PENDING` UPI row always has `upi_txn_ref` NULL; that stopped being true with this rule (the index is unchanged and still applies). Tests: `BR-94q: a verified UPI reference is recorded on the pending payment, outside and before the confirm transaction, so it survives a confirm that rolls back`; `BR-94q: cancelling a pending UPI sale whose recorded reference the gateway reports captured is 409 CONFLICT (UPI_PAYMENT_CAPTURED); nothing is cancelled or marked FAILED`; and the BR-94q tests beside them in `sales.test.ts` and `sales.db.test.ts`.

---

### BR-95 — Market sales draw from the LIVE_MARKET allocation; Direct sales draw from pooled stock
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decision 2026-10-11, D2; relates to BR-13 and the `allocation_channel` enum |
| **Status** | DERIVED |
| **Layer** | Server-side, `sales` service stock selection; `allocation_channel`, `inventory_batches`, `stock_ledger` |
| **Scope** | Track 1 |

**Rule.** A `MARKET` sale draws only from stock allocated to the `LIVE_MARKET` channel for the warehouse; a `DIRECT` sale draws from the warehouse's pooled `ACTIVE` batch stock (Owner decision 2026-10-11, D2). A MARKET quantity above the LIVE_MARKET allocation is refused 409 `SALE_STOCK_CHANGED` even when pooled stock exists, and never exceeds the batch's unheld `qty_available` either. **DIRECT availability (owner decision 2026-10-11, superseding the earlier "net of other allocations" reading):** the sum of `qty_available` over the warehouse's sellable batches (status `ACTIVE`, grade not `REJECT`, not expired on the Asia/Kolkata day, GRN not `REJECTED`/`AWAITING_QC`/`QC_PENDING`), minus the stock held by pending UPI sales (order items of `PENDING_PAYMENT` DIRECT and MARKET sales, BR-94). It is **not** limited to the Reserve/Buffer share and **not** net of the ONLINE or LIVE_MARKET allocations (see the BR-12 interaction note); a DIRECT sale does not decrement any allocation row. Known consequence: after a DIRECT sale draws stock an ONLINE or LIVE_MARKET allocation was counting on, that allocation's stored `available_qty` (allocated − consumed − reserved) still counts it; every availability read (customer catalog, cart reservation, allocation dashboard, market-day remaining) is therefore capped by the batch's unclaimed shelf (BR-100), so none of them overstates what is on the shelf. A cart reservation made before the DIRECT sale can still exceed the shelf afterwards; for that, and as the general backstop, the stock ledger trigger refuses the later consumption with 409 (`STOCK_UNAVAILABLE` at online checkout, `SALE_STOCK_CHANGED` for MARKET), never negative stock. Batch choice is FEFO (earliest expiry first) in both cases, and each draw writes a `SALE` row to `stock_ledger` with `order_id`, never to a balance column directly (CLAUDE.md §2.3). `GET /sales/products?channel=DIRECT|MARKET` lists only what that channel can sell.

**Failure mode if unenforced.** Market stock is double-sold to Online customers, or a counter sale sells more than is on the shelf (negative stock), or an online order that lost its stock to the counter fails as a server error instead of a stock conflict.

**Test contract.**
- `BR-95a` `GET /sales/products?channel=MARKET` returns only products with LIVE_MARKET allocation and quantities equal to that allocation; `channel=DIRECT` returns ALL pooled ACTIVE sellable stock (a 10 kg batch allocated 6/2/1/1 shows 10 kg), not net of other allocations.
- `BR-95b` A MARKET sale decrements the LIVE_MARKET allocation and the batch through a `SALE` ledger row; a DIRECT sale decrements pooled batch stock and leaves the LIVE_MARKET allocation untouched.
- `BR-95c` A MARKET sale above the LIVE_MARKET allocation is 409 `SALE_STOCK_CHANGED` although pooled stock would cover it; nothing is written.
- `BR-95d` A DIRECT sale cannot draw batches that are not `ACTIVE`, are expired, are `REJECT` grade, or whose GRN is rejected or still in QC; it may draw stock allocated to any channel (owner decision 2026-10-11).
- `BR-95e` FEFO: with two batches the one expiring first is drawn first; a sale spanning both writes two ledger rows whose quantities sum to the line quantity.
- `BR-95f` `inventory_batches.qty_available` after the sale equals the sum of its ledger rows (trigger-maintained cache, never written directly).
- `BR-95g` An invalid `channel` value on `GET /sales/products` is 422; HORECA or B2B on this route is 501 or 422, never an empty list that looks like "no stock".
- `BR-95h` Cross-warehouse: a Sub admin cannot sell stock of another warehouse; a product id from another warehouse is 404, not 403.
- `BR-95i` A DIRECT sale sells beyond the 20% non-online share up to the total pooled stock minus pending UPI holds (DIRECT and MARKET); one gram more is 409 `SALE_STOCK_CHANGED`; no allocation row changes.
- `BR-95j` Two concurrent DIRECT sales for the last kilogram (after the allocation share is exceeded): one 201, one 409 `SALE_STOCK_CHANGED`; `qty_available` ends at 0, never negative.
- `BR-95k` After DIRECT sales drew stock an ONLINE allocation still counts on, the online checkout's SALE ledger movement over the remainder is 409 `STOCK_UNAVAILABLE` (nothing written, allocation not consumed, stock not negative); a MARKET quote is capped at the shelf quantity, not the allocation; the stored ONLINE `available_qty` is unchanged (no allocation write) while the effective ONLINE availability reads the shelf (BR-100).

---

### BR-96 — The sales dashboard counts only paid-and-completed sales
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decisions 2026-10-11, D5, D6; consistent with the revenue definition (BR-63, contradiction 19) |
| **Status** | DERIVED |
| **Layer** | Server-side, `sales` summary query; `GET /sales/summary` (`sales.dashboard.view`) |
| **Scope** | Track 1 |

**Rule.** `GET /sales/summary` counts and sums only orders with `payment_status = PAID` and `status = PICKED_UP` and `completed_at` set, for the DIRECT and MARKET channels, dated by the Asia/Kolkata day of `completed_at`. A pending UPI sale, a failed attempt (`sale_attempts`) and a cancelled sale are excluded. Totals are exact integer paise. The summary is confined to the actor's scope (`own` = their warehouse). Broken down by channel and payment method.

**Failure mode if unenforced.** The dashboard shows revenue for UPI payments that never arrived, or for attempts that rolled back.

**Test contract.**
- `BR-96a` A pending UPI sale is not counted; after `POST /sales/{id}/payments/upi/confirm` it is counted exactly once.
- `BR-96b` A failed sale (stock changed, insufficient wallet, walk-in wallet) appears in `sale_attempts` and never in the dashboard.
- `BR-96c` The summary count and total equal the sum of the `PAID` + `PICKED_UP` rows in `GET /sales` for the same filter, in integer paise.
- `BR-96d` Dates use the Asia/Kolkata day of `completed_at`: a sale completed at 23:59 IST and one at 00:01 IST land on different days.
- `BR-96e` Scope: a Sub admin's summary excludes other warehouses' sales; TOHFA_ADMIN and SUPER_ADMIN see all; MAIN_WH_ADMIN sees `own`.
- `BR-96f` Permission matrix: 401 without a token; 403 for FARMER, FARMER_ADMIN, CUSTOMER; 200 for the four admin roles.
- `BR-96g` Online orders are excluded from this summary (channel filter), and the revenue report (BR-63) is unchanged.

---

### BR-97 — Support replies and reads for the Sub Warehouse Admin strip farmer-identifying internal notes
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decision 2026-10-11, D11; extends BR-16 |
| **Status** | DERIVED |
| **Layer** | Server-side, `customers` support-ticket routes; reuses `support.ticket.respond`; `customer.support_history.view`; `support_messages` append-only at the database level (migration 0066) |
| **Scope** | Track 1 |

**Rule.** A Sub Warehouse Admin reads a customer's support tickets (`GET /customers/{customerId}/support-tickets`, `.../{ticketId}`) and replies (`POST .../replies`) (Owner decision 2026-10-11, D11). The reply route is **double-gated** (owner decision 2026-10-11, keep both): `customer.support_history.view` is checked first and its resolved scope decides which customers are visible (BR-91), then `support.ticket.respond` (granted `all` to the warehouse admins, so it never confines anything) authorises the write; the caller needs both. Internal notes, attachments and message bodies that name a farmer (farmer name, farm name, farmer id or code, village, batch code, GPS) are stripped or redacted from every response shape returned to an `own` actor, in the same allow-list manner as BR-16: an internal note that names a farmer is removed; other text has the identity replaced by `[redacted]` and the message flagged `redacted: true`. The reply text and attachment key typed by ANY actor are checked: a reply naming a known farmer identity is **refused** with 422 `VALIDATION_FAILED` (never silently rewritten), so a stored reply cannot carry a farmer identity into a customer-facing thread. Replying to a `CLOSED` ticket is 409 `CONFLICT`. Ticket visibility follows BR-91; out-of-scope is 404, never 403. The reply is a ledger-style append, never an edit of earlier messages, and `support_messages` refuses UPDATE, DELETE and TRUNCATE at the database level. The API reports ticket statuses as `OPEN`, `IN_PROGRESS`, `RESOLVED`, `CLOSED`; the database stores `INVESTIGATING` for the second and the service maps it to `IN_PROGRESS` (the vocabulary of every admin support API). Message `senderRole` is derived (the table has no role column) and `attachmentUrl` is the stored attachment key; openapi `AdminCustomerSupportMessage` documents both.

**Failure mode if unenforced.** A farmer's identity travels from an internal note to the customer through a support reply.

**Test contract.**
- `BR-97a` A ticket whose internal note contains a farmer name, farm name or farmer id is returned to SUB_WH_ADMIN with that note removed or redacted; asserted recursively for the list, detail and reply responses.
- `BR-97b` A reply posted by SUB_WH_ADMIN is stored and visible on the thread, 201, with the ticket id and author id only; an attempt to reply to a ticket of an out-of-scope customer is 404.
- `BR-97c` A reply body containing a known farmer identity (from the redaction list for that customer and ticket) is refused 422 `VALIDATION_FAILED` with `errors["body.message"]`, for every actor scope; nothing is stored or audited, and the customer-facing thread contains no farmer data (BR-16a).
- `BR-97d` Permission matrix: `GET` tickets requires `customer.support_history.view`; `POST` reply requires BOTH `customer.support_history.view` (checked first, decides visibility) and `support.ticket.respond`; 401 without a token, 403 for FARMER, FARMER_ADMIN and CUSTOMER on these admin routes. The order of the two checks is asserted.
- `BR-97e` TOHFA_ADMIN and SUPER_ADMIN (scope `all`) still see the unredacted internal note (the strip is for the `own` scope; driven by scope, not role).
- `BR-97f` The reply writes one audit row inside the same transaction, containing ids only.
- `BR-97g` Support ticket customer PII follows BR-92: the customer mobile and e-mail in the ticket payload are masked for `own` (the ticket shapes carry no customer contact field at all).
- `BR-97h` (DB level) `UPDATE`, `DELETE` and `TRUNCATE` on `support_messages` are refused (migration 0066, `app_make_append_only`).
- `BR-97i` Replying to a `CLOSED` ticket is 409 `CONFLICT` and stores nothing.

---

### BR-98 — Sale totals use integer paise; GST and the active-customer window come from system_config
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decision 2026-10-11, D7; extends CLAUDE.md §2.2 and §2.7 |
| **Status** | DERIVED |
| **Layer** | Server-side, `sales` and `customers` services; `system_config.retail_gst_rate_percent` (default 0), `system_config.active_customer_window_days` (default 90); invoice number counter |
| **Scope** | Track 1 |

**Rule.** All sale arithmetic is in integer paise through `Money`; no float is used at any step (Owner decision 2026-10-11, D7). The GST rate is read from `system_config.retail_gst_rate_percent` (default 0) and never from a constant. GST is computed once per invoice, not per line: `gst = round_half_up(sum_of_line_paise * rate_percent / 100)` in integer arithmetic (add 50 before the integer division by 100 on rate-in-percent times paise), the total is `subtotal + gst`, and the per-line display amounts are informational only and sum to the subtotal exactly. The "active customer" definition used by BR-91 is a customer with a completed order or top-up within `system_config.active_customer_window_days` (default 90) days of now (Asia/Kolkata); "new" is a customer created within the same window. Invoice numbers come from a counter that is gap-free for committed sales, with no collision under concurrency (BR-87h); a rolled-back sale does not consume a number.

**Failure mode if unenforced.** Rs 0.01 rounding drift on every GST sale, a hard-coded 5% or 90-day literal, or invoice numbers with gaps or duplicates that fail an audit.

**Test contract.**
- `BR-98a` With `retail_gst_rate_percent = 0` the total equals the subtotal exactly and `gst` is 0.
- `BR-98b` With a rate of 5 and a subtotal of 1 999 paise, GST is 100 paise (99.95 rounds half up), total 2 099; with 1 990 paise GST is 100 paise (99.5 rounds half up) and with 1 989 paise GST is 99 paise; all values are integers.
- `BR-98c` GST is computed per invoice: two lines of 1 010 paise at rate 5 give GST 101 (from 2 020), not 102 (per-line half-up); the test fails if rounding is per line.
- `BR-98d` Changing `system_config.retail_gst_rate_percent` in the database changes the next quote and sale with no redeploy; a source grep finds no literal rate in the service (CLAUDE.md §2.7).
- `BR-98e` A property test over random lines and rates confirms `total = subtotal + gst` in integers, and `Money` values are strings of integer paise (never a float, never a decimal).
- `BR-98f` `active_customer_window_days` is read from `system_config`: a customer whose last activity is 89 days ago is active at 90 and not at 60; "new" uses the same window on `created_at`.
- `BR-98g` (DB level) Invoice numbers are unique and gap-free across N concurrent sales; a rolled-back sale does not advance the counter (BR-87a, BR-87h).
- `BR-98h` The quote total equals the later `POST /sales` total for unchanged price and stock, to the paise.
- `BR-98i` A missing `system_config` row falls back to the documented default (0 and 90) and logs it, rather than 500 or float arithmetic.

---

### BR-99 — The admin order detail serves every channel, inside the caller's warehouse scope, farm-anonymous and without the handover OTP
| | |
|---|---|
| **Source** | Derived rule (not client-signed): owner decision 2026-10-11 (a general admin order-detail read; `GET /admin/sales/{saleId}` serves only DIRECT and MARKET); extends BR-16, BR-20, BR-30, BR-90 and BR-92 |
| **Status** | DERIVED |
| **Layer** | Server-side, `orders/fulfilment` module: `GET /admin/orders/{orderId}`, permission `order.list.view_all` (existing code); scope predicate in SQL (`warehouseScopeFilter`); allow-list serializer plus a strict response schema |
| **Scope** | Track 1 |

**Rule.** `GET /admin/orders/{orderId}` returns one order of any channel (`ONLINE`, `DIRECT`, `MARKET`, `HORECA`, `B2B`). The warehouse scope is an explicit SQL predicate: scope `all` (SUPER_ADMIN, TOHFA_ADMIN, MAIN_WH_ADMIN) sees every warehouse; `own` for a Sub Warehouse Admin sees only its warehouse; an order at another warehouse returns the same 404 `problem+json` as an unknown id, never 403 (BR-30). A scope that carries a customer or farmer id fails closed (404) on this admin route, so a CUSTOMER, whose `order.list.view_all` grant is `own`, gets 404 here and keeps using `/orders/{id}`. The response is built by an allow-list (`AdminOrderDetail`): order identity, channel, status, fulfilment type, payment method and status, warehouse `{id, name}`, buyer (customer id, code, name, or the walk-in name) with the mobile masked to its last four digits for every scope (BR-92; like `Sale`, this response never carries a full mobile), lines (crop name, grade, kg to 3 decimals, unit price, GST rate and amount, line total), totals as `Money` strings read from the stored order (never recomputed), the latest invoice reference `{id, invoiceNumber, status}` or null, delivery date and slot, `otpRequired` and `otpVerifiedAt`, a timeline of status changes and times, and `placedAt`, `packedAt`, `completedAt`, `cancelledAt`. Never returned, at any depth: `farmerId`, `sourceFarmerId`, farm, village, GPS, FMB, batch or allocation ids or codes (implementer's choice, consistent with `GET /admin/sales/{saleId}`: no batch identifiers at all), the delivery OTP, its hash or the attempt count (BR-20), the delivery address (customer PII, BR-92, except for the narrow dual fulfilment exception below), and the history note or actor (free text can name a farmer). Narrow exception (owner decision 2026-11-16 Dual Fulfilment, P0-70): `deliveryAddress` is returned on `AdminOrderDetail` ONLY when `fulfilment_type = 'DELIVERY'`, and ONLY to a caller within warehouse scope. Pickup orders continue returning null/no address. List endpoints never return addresses. Masked customer mobile rules under BR-92 remain strictly enforced. The read writes no audit row (BR-35 covers mutations).

**Failure mode if unenforced.** A Sub admin reads another warehouse's orders, or learns by a 403 which order ids exist; a counter screen or support agent sees the farmer behind a lot, or the handover OTP that proves delivery.

**Test contract.**
- `BR-99a` An order at another warehouse is 404 for SUB_WH_ADMIN with the same `problem+json` body (ignoring the id and trace id) as an unknown id, never 403; scope `all` and MAIN_WH_ADMIN at `own` with no warehouse see it.
- `BR-99b` The response key set equals the documented set even when the internal record carries farm, batch and OTP fields; the strict schema rejects an unknown key at any depth.
- `BR-99c` The customer mobile and a walk-in mobile are masked to the last four digits for `own` and `all`; no run of five consecutive digits of a stored mobile appears anywhere in the JSON; a missing mobile is null.
- `BR-99d` Totals and line amounts are the stored values as exact `Money` strings (`950.50`, `0.10`, `47.53`), and quantities keep three decimals (`0.125`).
- `BR-99e` Reading a detail writes no `audit_log` row and performs no write.
- `BR-99f` Permission matrix: 401 without a token; 403 for FARMER and FARMER_ADMIN; 200 for SUB_WH_ADMIN (own warehouse), MAIN_WH_ADMIN, TOHFA_ADMIN and SUPER_ADMIN; CUSTOMER gets 403 on this admin route (it holds `none` on `order.list.view_all`, BR-101a), the same for its own order and for an unknown id, so the 403 reveals no row; a malformed id is 422. `GET /:orderId` does not shadow the POST action routes.
- `BR-99g` Each of ONLINE, DIRECT, MARKET, HORECA and B2B is returned, schema-valid, with no farm-identity, batch or OTP key at any depth (recursive scan), and neither the farmer's name nor the batch code from the history notes or batch appears in the JSON.
- `BR-99h` `otpRequired` is true for an unverified OTP order and the plaintext OTP never appears; the invoice reference is present when an invoice exists and null otherwise.
- `BR-99i` (derived, review of 2026-10-13) A DIRECT/MARKET sale cancelled after its UPI payment was captured carries `payment_status = REFUND_DUE` (migration 0068, BR-94i); its detail is 200 with `paymentStatus = REFUND_DUE`, never a 500 from the response schema.
- `BR-99j` (owner decision 2026-11-16, P0-70) For `fulfilment_type = 'DELIVERY'`, `deliveryAddress` (`{ line1, line2, city, district, state, pincode, lat, lng }`) is returned to callers within warehouse scope. For `fulfilment_type = 'PICKUP'`, `deliveryAddress` is null. Customer mobile remains masked (BR-92).

---

### BR-100 — Availability shown to customers and admins never exceeds the shelf
| | |
|---|---|
| **Source** | Derived rule (not client-signed): consequence of the owner decision 2026-10-11 that DIRECT counter sales draw all pooled ACTIVE stock (BR-95, BR-12 interaction note); extends BR-12c, BR-22 and BR-24 |
| **Status** | DERIVED |
| **Layer** | Server-side SQL, one shared fragment (`apps/api/src/db/shelfAvailability.ts`) used by the catalog, cart, allocations and sales-read repos |
| **Scope** | Track 1 |

**Rule.** A DIRECT sale decrements the batch (`qty_available`, through the ledger) but no allocation row, so an allocation's stored `available_qty` (allocated − consumed − reserved) can count stock that is no longer on the shelf. Every read that presents ONLINE or LIVE_MARKET allocation availability therefore uses the **effective** figure: `effective = max(0, min(allocation.available_qty, shelf_free(batch)))`, where `shelf_free(batch) = max(0, qty_available − Σ reserved_qty of all the batch's allocation rows (cart holds, BR-22) − stock held by pending UPI DIRECT and MARKET sales on the batch (BR-94))`. Because one batch carries one row per channel (`UNIQUE (batch_id, channel)`), the per-row cap is the per-batch cap for one channel; a figure summed over channels of one batch (the cart's total-availability breakdown) is capped per batch by `shelf_free`, so the sum never exceeds the shelf. Sites: the customer catalog (`availableQty` in list, detail, search, featured), the cart reservation (it row-locks the batch as well as the ONLINE allocation, and reserves only when the requested quantity is within the effective figure), the cart's 409 breakdown, the admin allocation dashboard (`availableQtyKg`; the stored allocated/consumed/reserved figures are returned unchanged) and the market-day `remainingQtyKg`. BR-12c stands: online availability is ONLINE-bucket stock only, never Reserve; a request above the ONLINE bucket itself is still 409 `INSUFFICIENT_ALLOCATION`, and a request within the bucket but above the effective figure is 409 `STOCK_UNAVAILABLE`. Write semantics are unchanged: no allocation row is written by a read, and a DIRECT sale still writes no allocation row. With no DIRECT sale (and no other ledger movement outside the allocations) the effective figure equals the stored `available_qty`.

**Failure mode if unenforced.** The catalog and cart offer stock a counter sale already took; customers reserve it and build a cart that fails 409 `STOCK_UNAVAILABLE` at checkout; the dashboard and market-day screens tell staff there is stock that is not on the shelf.

**Test contract.**
- `BR-100a` After a DIRECT sale takes 9.5 kg of a 10 kg batch allocated ONLINE 7 / LIVE_MARKET 1 / RESERVE 1 / BUFFER 1, the catalog list, detail, search and featured reads show `availableQty` `0.500`, not `7.000`; after the shelf is fully taken the product is never offered with stock: it is not featured, and list, search and detail show it only as `RESTOCKING_SOON` with no price or quantity (amended 2026-12-07 by BR-261; it used to be "not listed and the detail is 404").
- `BR-100b` In that state a cart add of 1 kg is 409 `STOCK_UNAVAILABLE` with no reservation written; 0.5 kg succeeds; one more gram is then 409 (the shelf is held by the first cart); a request above the ONLINE bucket itself is still 409 `INSUFFICIENT_ALLOCATION` (BR-12c).
- `BR-100c` The allocation dashboard returns `availableQtyKg` `0.500` for the ONLINE row and the stored `allocatedQtyKg`, `consumedQtyKg` and `reservedQtyKg` unchanged; no allocation row is written by the reads.
- `BR-100d` The market-day `remainingQtyKg` is capped by the shelf in the same way (`0.500`, not the LIVE_MARKET allocation's `1.000`).
- `BR-100e` Multi-channel: with cart reservations and pending UPI holds on the batch, the effective ONLINE figure is the shelf minus those claims, and the cart breakdown's total across channels never exceeds the shelf.
- `BR-100f` With no DIRECT sale, catalog, cart, dashboard and market-day figures equal the stored allocation `available_qty` exactly as before.

---

### BR-101 — The admin order queue and order actions are confined by the resolved scope; a customer-owned scope sees nothing
| | |
|---|---|
| **Source** | Derived rule (not client-signed): security fix 2026-10-11; extends BR-30, BR-36 and BR-99 |
| **Status** | DERIVED |
| **Layer** | Server-side, `orders/fulfilment` module: `GET /admin/orders` (`order.list.view_all`) filters in SQL with `warehouseScopeFilter` on the resolved scope; the action routes (`assign-warehouse`, `pack`, `dispatch`, `verify-otp`) also apply `warehouseVisible` after loading the order |
| **Scope** | Track 1 |

**Rule.** `docs/rbac.json` grants CUSTOMER `none` on `order.list.view_all` (customers view their own orders via `/orders` through `order.view_own`), so a CUSTOMER token gets `403 FORBIDDEN` from `requirePermission` on `GET /admin/orders` and detail. In addition, the list is confined by the resolved scope: even if granted or scoped, a scope whose winning role is not warehouse admin or higher fails closed (`FALSE` filter, 404 on detail). Scope `all` (SUPER_ADMIN, TOHFA_ADMIN, MAIN_WH_ADMIN) sees every warehouse; `own` for a Sub Warehouse Admin sees only its warehouse. A `warehouseId` filter only narrows the scope: naming another warehouse (or an unknown id) returns `200` with an empty page, never 403 (BR-30; this replaces the earlier 403 `WAREHOUSE_SCOPE_VIOLATION`). CUSTOMER, FARMER and FARMER_ADMIN hold `none` on the action permissions and get 403 from `requirePermission`; the action services additionally treat a customer- or farmer-owned scope as 404 with nothing written, so a future grant cannot open them. A list item carries only `id`, `orderNumber`, `status`, `channel`, `fulfillmentType`, `warehouseId`, `itemCount`, `totalAmount`, `paymentStatus`, `deliveryDate`, `placedAt`, `customerName` and `customerMobileMasked`: no farm identity (no `farmerId`, farm name, farm location, GPS or FMB, BR-16) and no other buyer PII (no customer id, full mobile, e-mail, address or OTP). `customerName` and `customerMobileMasked` describe the BUYER exactly as the order detail does (BR-99 `buyer.name` / `buyer.mobileMasked`): the registered customer's name and mobile, or the walk-in buyer's for a counter sale with no customer; the mobile is masked to its last four digits for every scope by the same masker as the detail (BR-92 format); either is `null` when the order carries none. They are read in the list query itself (a LEFT JOIN, no per-row lookup). The customer-facing `/orders` routes (`order.view_own` and the rest) are unchanged.

**Owner amendment 2026-10-23.** The admin mobile order queue needs to show who the order is for. The owner amended this rule to allow exactly two buyer fields on the list item, `customerName` and the masked mobile `customerMobileMasked` (BR-92). Nothing else changes: the scope confinement, the CUSTOMER/FARMER/FARMER_ADMIN 403s, the empty-not-403 filter and every farm-identity prohibition stand as before.

**Owner amendment 2026-10-26 (D1).** The list item also carries two fulfilment timestamps, both nullable ISO instants: `packedAt`, the order's `packed_at` column (the value the BR-99 detail reports as `packedAt`), and `readyAt`, the earliest `order_status_history` row with `to_status = 'READY_FOR_PICKUP'` (`orders` has no such column; earliest is UNCONFIRMED, though no transition re-enters that status). Both are read in the list query itself (a column and a LEFT JOIN LATERAL aggregate), not per row from the service. The documented key set is now the thirteen keys above plus `packedAt` and `readyAt`; every farm-identity prohibition, the buyer-PII prohibition and the masked-mobile rule are unchanged. Search (`q`) is BR-127.

**Failure mode if unenforced.** Any customer with the app lists every order of every customer and warehouse (order numbers, totals, channels, warehouses), and a Sub admin learns from a 403 that another warehouse has orders on a given day.

**Test contract.**
- `BR-101a` A CUSTOMER token on `GET /admin/orders` is 403 `FORBIDDEN` (held `none` on `order.list.view_all`); `GET /admin/orders/{orderId}` is 403; `assign-warehouse`, `pack`, `dispatch` and `verify-otp` are 403 and the order row (status, warehouse, OTP attempts) is unchanged; the action services return 404 and write nothing for a customer-owned scope. The same holds for a CUSTOMER token with no customer record (`customerId` null, as every self-registered customer has): the fail-closed follows the resolved role's `scopeDimension` in `docs/rbac.json`, not the presence of a customer id.
- `BR-101b` 401 without a token; FARMER and FARMER_ADMIN get 403 on the list.
- `BR-101c` A Sub admin lists only its warehouse; `warehouseId` of another warehouse is `200` with an empty page, the same body as an unknown warehouse id, never 403.
- `BR-101d` MAIN_WH_ADMIN, TOHFA_ADMIN and SUPER_ADMIN list both warehouses; `warehouseId` narrows to one.
- `BR-101e` A list item's key set equals the documented set (since the owner amendment of 2026-10-26 including `packedAt` and `readyAt`, which equal the order's `packed_at` and its first `READY_FOR_PICKUP` history row, null when absent); no farm-identity, address or OTP key at any depth, and no buyer or mobile key other than the two allowed by the owner amendment of 2026-10-23 (`customerName`, `customerMobileMasked`). `customerMobileMasked` equals the BR-92 mask of the buyer's stored mobile (`*` for every character but the last four), the full mobile (and any run of more than four of its digits) never appears in the JSON, and no farmer's name appears either.

---

### BR-102 — Inter-warehouse transfers move stock only through the ledger, need a high-value approval, and are received by the destination
| | |
|---|---|
| **Source** | Derived rule (not client-signed): warehouse operations backend, October 2026; implements BR-26 and the `stock_transfers` model of `0005_warehouse_inventory.sql`; no requirement document or screen exists |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-transfers/`; `stock_transfers`, `stock_transfer_items` (`0069_warehouse_operations.sql`); `system_config.transfer_high_value_threshold_paise` |
| **Scope** | Track 1 |

**Rule.**
1. **Create** `POST /warehouse-transfers` needs `transfer.inter_warehouse.initiate` (BR-26: Super Admin and Main only) and an `Idempotency-Key` (a replay returns the original transfer and moves nothing twice; the same key with another body is 409 `IDEMPOTENCY_KEY_REUSED`). The body names a source and a destination warehouse (different, both existing and active, else 422) and 1-50 lines of `{ batchId, qtyKg }` with distinct batches. Every batch must be `ACTIVE` and in the source warehouse (else 422), and `qtyKg` (a positive decimal string, at most 3 decimals) may not exceed the batch's free shelf quantity (`shelfFreeSql`, BR-100: `qty_available` minus cart holds and pending UPI counter sales), else 409 `STOCK_UNAVAILABLE`. A caller whose scope does not reach the source warehouse gets 404.
2. **Value.** Each line snapshots the batch's `cost_per_kg`; its value is `round(qtyKg x cost_per_kg x 100)` integer paise, computed in SQL `numeric`, never a float. The transfer total is the sum, returned as `Money`. A line whose batch has no cost has no value and marks the transfer `hasUnvaluedLines` (UNCONFIRMED: such a transfer always needs approval, so a missing cost can never slip a valuable transfer past the threshold).
3. **Approval.** When the total is at or above `system_config.transfer_high_value_threshold_paise` (seeded 5,000,000 = Rs 50,000, UNCONFIRMED; a missing or unusable row falls back to that figure) or any line is unvalued, the transfer is created `PENDING_APPROVAL` and no stock moves. `POST /warehouse-transfers/{id}/approve` (`transfer.high_value.approve`, Super Admin only; `Idempotency-Key` required) dispatches it. The approver may not be the initiator: 403 `SELF_APPROVAL_FORBIDDEN` (also a DB CHECK). Below the threshold the transfer is dispatched at creation.
4. **Dispatch** (at creation, or at approval) runs in ONE transaction: the batches are row-locked, the free-shelf check is repeated (409 `STOCK_UNAVAILABLE` on any shortfall, nothing written), one `TRANSFER_OUT` ledger row per line (`qty_delta = -qtyKg`, `ref_type = 'STOCK_TRANSFER'`, `ref_id` = transfer) is inserted and referenced as `out_ledger_id`, and the status becomes `IN_TRANSIT` with `dispatched_at`. Stock in transit belongs to no warehouse. No balance column is written by the service (CLAUDE.md 2.3).
5. **Receive** `POST /warehouse-transfers/{id}/receive` (`transfer.inter_warehouse.receive`; `Idempotency-Key` required) only from `IN_TRANSIT`, by a scope that reaches the DESTINATION warehouse: a Sub admin of the source warehouse gets 403 `WAREHOUSE_SCOPE_VIOLATION` (it can already read the transfer, so a 404 would hide nothing), any other Sub admin 404. The body gives `qtyReceivedKg` for EVERY line (0 to `qtySentKg`; more than sent is 422). For each line with a positive quantity a new destination batch is created (same crop, grade, source farmer, cost and expiry as the source batch; `qty_received` = received; code `<source batch code>/<transfer number>`) and one `TRANSFER_IN` ledger row adds the quantity (`in_ledger_id`). A line received short records the variance (`variance_qty`, generated) and sets `hasDiscrepancy`; a `receiptNote` is then required (422 without it). The shortfall is NOT written off automatically (UNCONFIRMED: it is evidence for a later stock adjustment or a BR-103 issue). Status becomes `RECEIVED` with `received_by`/`received_at`. Destination batches get no allocation rows (UNCONFIRMED: they sell as pooled DIRECT stock until allocated through the allocation tools).
6. **Cancel** `POST /warehouse-transfers/{id}/cancel` (`transfer.inter_warehouse.initiate`) with a required `reason`, only from `PENDING_APPROVAL` (no stock has moved). An `IN_TRANSIT` or later transfer is 409 `INVALID_STATE_TRANSITION`: once dispatched it can only be received.
7. **Reads** `GET /warehouse-transfers` and `GET /warehouse-transfers/{id}` need `transfer.inter_warehouse.view`. A Sub admin sees only transfers whose source OR destination is its warehouse; any other transfer and an unknown id are the same 404. Filters: `status`, `warehouseId` (either side; another warehouse for a Sub admin is an empty page), `direction` (`INBOUND` / `OUTBOUND`, relative to `warehouseId`, which it then requires). Lines carry batch id and code, crop id, grade, quantities, value and destination batch, never a farmer id.
8. Every state change (create, approve, cancel, receive) writes one audit row in the same transaction, masked: ids, status, warehouse ids, line count and total paise; never the notes, reason or receipt note. Illegal transitions are 409 `INVALID_STATE_TRANSITION` and write nothing.

**Failure mode if unenforced.** Stock is double-counted in transit or lost between two ledgers, a Sub admin empties its own warehouse (BR-26), a valuable transfer is self-approved, or a shortfall at the destination disappears without a trace.

**Test contract.** (`apps/api/src/modules/warehouse-transfers/warehouse-transfers.test.ts`)
- `BR-102a` Create body validation: distinct warehouses, 1-50 distinct lines, positive decimal-string quantities, strict body; `Idempotency-Key` is required.
- `BR-102b` Below the threshold a transfer is created `IN_TRANSIT` and one `TRANSFER_OUT` row per line is written in the same transaction; a quantity above the free shelf is 409 `STOCK_UNAVAILABLE` and writes nothing.
- `BR-102c` At or above the threshold (read from `system_config`, fallback when missing) or with an unvalued line it is `PENDING_APPROVAL` and no ledger row is written; the value is exact integer paise.
- `BR-102d` Approve: only from `PENDING_APPROVAL`; the initiator is 403 `SELF_APPROVAL_FORBIDDEN`; a successful approval dispatches (ledger rows, `IN_TRANSIT`).
- `BR-102e` Receive: only `IN_TRANSIT`; every line required; over-receipt 422; short receipt needs a note, flags the discrepancy and records the variance; one `TRANSFER_IN` row per positive line into a new destination batch.
- `BR-102f` Receive scope: a Sub admin of the destination receives; of the source gets 403 `WAREHOUSE_SCOPE_VIOLATION`; of an unrelated warehouse gets 404.
- `BR-102g` Cancel: only `PENDING_APPROVAL`, reason required; `IN_TRANSIT` is 409 `INVALID_STATE_TRANSITION`.
- `BR-102h` Reads: a Sub admin sees only transfers touching its warehouse; another and an unknown id are the same 404; no farmer id in any response.
- `BR-102i` One masked audit row per state change, in the same transaction; replaying an `Idempotency-Key` writes no second ledger or audit row.
- `BR-26a` / `BR-26b` TOHFA Admin and a Sub admin get 403 on create (asserted again in this file through the real router).

---

### BR-103 — Warehouse operational issues are warehouse-scoped, move along fixed transitions, and are audited without their free text
| | |
|---|---|
| **Source** | Derived rule (not client-signed): warehouse operations backend, October 2026; no requirement document or screen exists |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-ops/` (issues); `warehouse_issues`, `warehouse_issue_comments` (`0069_warehouse_operations.sql`) |
| **Scope** | Track 1 |

**Rule.**
1. An issue belongs to one warehouse and has an `issue_number` (`WI-000001`, from a sequence), a `category` (`EQUIPMENT`, `STORAGE`, `QUALITY`, `SAFETY`, `STAFFING`, `OTHER`), a `severity` (`LOW`, `MEDIUM`, `HIGH`, `CRITICAL`), a title (1-160), an optional description (up to 4000), a status, the reporter, an optional assignee and, once resolved, a resolution note. Categories and severities are fixed lists (UNCONFIRMED).
2. Reads (`warehouse.issue.view`) and writes (`warehouse.issue.manage`) are warehouse-scoped: Super Admin, TOHFA Admin and Main reach every warehouse; a Sub admin only its own (`own`, UNCONFIRMED: it runs the warehouse day to day, so it reports and works its own issues). Another or an unknown warehouse, and an issue id that is not in the named warehouse, are the same 404.
3. Status transitions: `OPEN -> IN_PROGRESS | RESOLVED`; `IN_PROGRESS -> OPEN | RESOLVED`; `RESOLVED -> CLOSED | IN_PROGRESS` (reopen, which clears `resolved_by`/`resolved_at`); `CLOSED` is terminal. Anything else is 409 `INVALID_STATE_TRANSITION`. Moving to `RESOLVED` needs a `resolutionNote` (422 without it). Closing needs no extra role (UNCONFIRMED).
4. The assignee must be an active user with a live role assignment whose role holds `warehouse.issue.manage` at `all` or `own` (read from `role_permissions`, the projection of `docs/rbac.json`, never from a list of role names; `view` and `conditional` do not qualify) and that reaches the warehouse by the role's `scopeDimension`: none (today Super Admin, TOHFA Admin, Main) reaches every warehouse, `warehouse_id` (Sub admin) only its assigned warehouse, any other dimension none. With today's grants that is a live Super Admin, TOHFA Admin or Main assignment, or a live Sub admin assignment to THIS warehouse; anyone else is 422. `null` unassigns.
5. Comments are an append-only thread (`warehouse_issue_comments`, UPDATE/DELETE refused by the database); a `CLOSED` issue takes no new comment (409 `INVALID_STATE_TRANSITION`).
6. Every create, change and comment writes one audit row in the same transaction. The image carries the issue number, category, severity, status and assignee id only, never the title, description, resolution note or comment body; `changedFields` names what changed. A change that alters nothing writes and audits nothing. Nothing is ever deleted.

**Failure mode if unenforced.** A Sub admin reads or closes another warehouse's issues, an issue is "resolved" with no record of how, a closed issue silently reopens, or a name typed into a description leaks through the audit log.

**Test contract.** (`apps/api/src/modules/warehouse-ops/warehouse-issues.test.ts`)
- `BR-103a` Create/update/comment/list body and query validation (fixed enums, lengths, strict bodies, paging).
- `BR-103b` Scope: a Sub admin lists, reads and writes its own warehouse; another and an unknown warehouse are the same 404; an issue under the wrong warehouse is 404.
- `BR-103c` Every legal transition succeeds and every illegal one is 409 `INVALID_STATE_TRANSITION` with nothing written; `RESOLVED` needs a note; reopen clears the resolver.
- `BR-103d` The assignee rule: a Sub admin of another warehouse, a non-admin and an unknown user are 422; `null` unassigns; eligibility follows the `warehouse.issue.manage` grant (withdrawing a role's grant, or making it `view`, makes that role unassignable; a Sub widened to `all` still reaches only its own warehouse).
- `BR-103e` Comments are append-only and refused on a `CLOSED` issue.
- `BR-103f` One masked audit row per change in the same transaction (no free text); a no-op writes nothing.
- `BR-103g` 401 without a token; 403 for farmer, customer and Farmer Admin on every route.

---

### BR-104 — The warehouse activity feed is a read-only, scoped merge of existing records
| | |
|---|---|
| **Source** | Derived rule (not client-signed): warehouse operations backend, October 2026; no requirement document or screen exists |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-ops/` (activity): one `UNION ALL` query in the repo; no table of its own |
| **Scope** | Track 1 |

**Rule.**
1. `GET /warehouses/{id}/activity` (`warehouse.activity.view`; Sub admin `own`) returns the warehouse's events newest first: `STOCK_MOVEMENT` (each `stock_ledger` row, with its movement type and signed kg), `GOODS_RECEIPT` (each goods receipt, at `received_at`), `TRANSFER` (each transfer sent or received by the warehouse, at its creation, with the current status and the direction), `ISSUE` (each BR-103 issue, at creation, with its current status and severity), `RETURN` (each return request against the warehouse's orders, at creation) and `DOCUMENT` (each BR-105 document, at creation).
2. **Why a UNION, not an activity table (UNCONFIRMED design choice).** Every event already exists as an immutable row with an immutable timestamp in a table that is the source of truth. A separate `warehouse_activity` table would be a second copy that every writer (goods receipts, sales, returns, transfers ...) must remember to fill in the same transaction, and one forgotten writer makes the feed silently incomplete. The UNION cannot drift from the records, needs no change to any other module, and each branch is served by an existing `(warehouse_id, created_at)`-style index with a per-branch `LIMIT`.
3. Each event is anchored to a timestamp that never changes (creation or receipt time), so keyset paging is stable: the cursor is an opaque encoding of `(occurredAt, type, sourceId)` of the last row, the order is `occurredAt DESC, type DESC, sourceId DESC`, and a page never repeats or skips a row. A malformed cursor is 422. `limit` is 1-100 (default 20).
4. Filters: `type` (one or more of the six types), `from`/`to` (inclusive Asia/Kolkata dates, `from <= to`, span capped by `system_config.report_max_range_days`, fallback 366).
5. An event carries `type`, `sourceId`, `occurredAt`, a `reference` (ledger movement type, GRN number, transfer number, issue number, return id or document type), `status` and `qtyKg` where they apply, `direction` for a transfer, and `actorId` where the source row records one. It never carries a farmer id, customer data or any free text (titles, notes, reasons).
6. Another or an unknown warehouse is the same 404. There is no write route; reading writes nothing.

**Failure mode if unenforced.** A Sub admin reads another warehouse's movements, the feed shows a different history from the ledger, or free text and farmer identity leak into a feed screen.

**Test contract.** (`apps/api/src/modules/warehouse-ops/warehouse-activity.test.ts`)
- `BR-104a` Query validation: types, real dates with `from <= to`, span cap, `limit` 1-100, malformed cursor 422, strict query.
- `BR-104b` Each of the six sources appears with its documented fields, newest first, and only for the requested warehouse.
- `BR-104c` Cursor paging over a fixed fixture returns every event exactly once across pages.
- `BR-104d` The type and date filters narrow the result.
- `BR-104e` Scope: another and an unknown warehouse are the same 404 for a Sub admin; 401 without a token; 403 for farmer, customer and Farmer Admin.
- `BR-104f` No event carries a farmer id, customer data or free text; reading writes nothing and there is no write route.

---

### BR-105 — Warehouse documents are scoped metadata over an uploaded file, with a derived expiry status, archived never deleted
| | |
|---|---|
| **Source** | Derived rule (not client-signed): warehouse operations backend, October 2026; closes BR-80 item 3 ("warehouse documents not built"); no requirement document or screen exists |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-ops/` (documents); `warehouse_documents` (`0069_warehouse_operations.sql`); `system_config.warehouse_document_expiry_warning_days`; the file is an `uploads` row signed through `POST /uploads/sign` with purpose `WAREHOUSE_DOCUMENT` |
| **Scope** | Track 1 |

**Rule.**
1. A document belongs to one warehouse and has a `docType` (`LICENSE`, `FSSAI`, `FIRE_SAFETY`, `LEASE`, `INSURANCE`, `OTHER`; fixed list, UNCONFIRMED), a title (1-160), an optional document number (up to 80), optional issue and expiry dates (`expiryDate >= issueDate`), the file (`uploadId`), and who uploaded it.
2. The file is an existing, non-deleted `uploads` row that the caller itself uploaded; another user's upload, a deleted one or an unknown id is 422 on `body.uploadId`. One upload backs at most one live document (409 `CONFLICT`). The file is never public; `GET` one document returns a short-lived signed `fileUrl`, the list does not.
3. **Status is derived at read time, never stored:** `ARCHIVED` when archived; otherwise `EXPIRED` when `expiryDate` is before today (Asia/Kolkata); `EXPIRING_SOON` when it is within `system_config.warehouse_document_expiry_warning_days` days (seeded 30, UNCONFIRMED; fallback 30 when the row is missing or unusable), the boundary day included; otherwise `ACTIVE` (including a document with no expiry date).
4. Reads need `warehouse.document.view` (Sub admin `own`); writes need `warehouse.document.manage` (Super Admin, TOHFA Admin and Main; Sub admin none, UNCONFIRMED: licences, leases and insurance are warehouse master data, as BR-79/BR-80). Another or an unknown warehouse, and a document id under the wrong warehouse, are the same 404.
5. `PATCH` edits `docType`, `title`, `documentNumber`, `issueDate`, `expiryDate` and may replace the file (`uploadId`, a renewal); at least one field; strict body. An archived document cannot be edited (409 `INVALID_STATE_TRANSITION`). `POST .../archive` archives once (a repeat is a 200 no-op that writes nothing). There is no delete and no un-archive (UNCONFIRMED).
6. The list filters by `docType` and derived `status` (`ACTIVE`, `EXPIRING_SOON`, `EXPIRED`, `ARCHIVED`), excludes archived documents unless `status=ARCHIVED` is asked for, and orders by expiry date (soonest first, no expiry last), then title.
7. Every create, edit and archive writes one audit row in the same transaction, masked: doc type, dates, archived flag and upload id, never the title or document number; `changedFields` names what changed. A no-op writes nothing.

**Failure mode if unenforced.** A lapsed fire-safety certificate shows as valid because a stored status was never refreshed, a Sub admin reads another warehouse's lease, a document points at someone else's file, or deleting a record destroys compliance evidence.

**Test contract.** (`apps/api/src/modules/warehouse-ops/warehouse-documents.test.ts`)
- `BR-105a` Body and query validation: fixed doc types, lengths, real dates with expiry not before issue, strict bodies, at least one field on `PATCH`.
- `BR-105b` The derived status for no expiry, far expiry, the warning boundary day, yesterday, and archived; the window comes from `system_config` with the documented fallback.
- `BR-105c` The upload rule: another user's, a deleted and an unknown upload are 422; a reused upload is 409.
- `BR-105d` Scope: a Sub admin reads its own warehouse and gets the same 404 for another and an unknown warehouse; a Sub admin is 403 on every write.
- `BR-105e` Edit changes only the given fields; an archived document is 409 on edit; archive is once and a repeat writes nothing.
- `BR-105f` The list filters by type and derived status and excludes archived rows by default.
- `BR-105g` One masked audit row per change in the same transaction (no title, no document number); a no-op writes nothing.

---

### BR-106 — Accepted goods are stocked as exactly one inventory batch, through the ledger, in the transaction that accepted them
| | |
|---|---|
| **Source** | Owner decisions 2026-10-14 (cost, batch code, grade, expiry, counter-offer timing; numbered 1-5 below); closes the "S-26 handles inventory batches" gap of `POST /admin/goods-receipts/{id}/quality-check`, which answered `batch: null` and stocked nothing; extends BR-10 (quality counter-offer), BR-12, BR-37 |
| **Status** | DERIVED (decisions 1-5 owner-approved; the items marked UNCONFIRMED are implementer defaults) |
| **Layer** | Server-side, `apps/api/src/modules/goods-receipts/` (`recordQualityCheck`, `stockAcceptedQualityCounterOffer`), called from `apps/api/src/modules/listings/counter-offers.service.ts` `respondAccept`; `inventory_batch_number_seq`, `quality_checks.expiry_on` / `storage_location` and the partial unique index `uq_inventory_batches_goods_receipt_id` (`0070_inventory_batch_on_qc_accept.sql`) |
| **Scope** | Track 1 |

**Rule.**
1. **Direct path.** A quality check with outcome `ACCEPTED` or `PARTIALLY_ACCEPTED`, an accepted quantity above zero and a grade other than `REJECT` stocks the receipt in the same transaction as the check: one `inventory_batches` row (`qty_available` 0), one `RECEIPT` row in `stock_ledger` that fills it through the trigger (`ref_type = 'GOODS_RECEIPT'`, `ref_id` = the receipt, `created_by` = the admin), the BR-12 channel allocation, and one `inventory.batch.assign` audit row. The quantity is `acceptedQtyKg` only, never the rejected part. The response's `batch` is that batch; otherwise `null`. A `REJECT` grade is never sellable, so it is never stocked (UNCONFIRMED: such a check is still recorded as given).
2. **Cost (decision 1).** `cost_per_kg` = the purchase order's agreed `price_per_kg`, as-is: the QC `priceAdjustment` is not applied and a quality counter-offer's price is not used.
3. **Code (decision 2).** `BATCH-<year>-<6-digit sequence>` from `inventory_batch_number_seq`, the `PO-`/`GRN-` pattern; one counter across years, never reset.
4. **Grade (decision 3).** The inspector's `assignedGrade` from the quality check, never the farmer's listed grade.
5. **Expiry (decision 4).** The check's optional `expiryOn` (a real calendar date, else 422), copied as given; `expiry_on` is NULL when it was not given. No shelf-life default is derived. `storageLocation` is copied the same way. Both are stored on the `quality_checks` row so a deferred batch (item 6) can use them.
6. **Counter-offer timing (decision 5).** Sending a quality counter-offer (`POST /admin/goods-receipts/{id}/counter-offer`) stocks nothing. The batch is created when the farmer ACCEPTS that offer (`POST /listings/{id}/counter-offers/{offerId}/accept`), in the accept's own transaction, with the grade, expiry and storage location of the receipt's quality check and the offer quantity capped at the receipt's gross quantity (UNCONFIRMED: an offer is not validated against what arrived, and stock may never exceed it). The audit row is `actor_type = SYSTEM` (the farmer's acceptance is audited separately as the farmer's action) and names the offer. A farmer reject or a lapse stocks nothing. A replayed `Idempotency-Key` stocks nothing again. The farmer's response stays the `Listing`; the batch is read on the receipt (`GoodsReceipt.batchId` / `batchCode`).
7. **One batch per receipt.** A receipt is stocked at most once, whichever path gets there first: the services lock the receipt row and check, and the partial unique index is the backstop (a quality check on an already-stocked receipt is 409 `CONFLICT` and nothing is written). So an accepted quality counter-offer on a receipt its quality check already stocked adds nothing.
8. **Atomicity.** Any failure while stocking rolls back the decision that accepted the goods (the quality check, the receipt status and their audit rows; or the farmer's acceptance) with it.

**Not decided and not built (UNCONFIRMED).**
- **Ordering conflict with decision 5.** The Sub Warehouse Admin app records the quality check FIRST and offers "Propose Counter-Offer" afterwards, on the recorded lot, for the accepted quantity. Item 1 stocks an accepted check at once, because the server cannot know a counter-offer will follow; so in that flow the batch already exists (and is sellable) while the offer is open, and item 6 only stocks a lot whose check accepted nothing (`REJECTED`) or none was stocked. Honouring decision 5 for the app's flow needs an owner choice: a QC flag or outcome that defers stocking, refusing a counter-offer on a stocked lot, or holding the batch unsellable while an offer is open.
- A receipt counter-offered with no quality check is not stocked on accept (there is no inspector grade, and decision 3 forbids the listed grade), and `recordQualityCheck` refuses a receipt that is no longer `AWAITING_QC`, so such a lot cannot be stocked through the API.
- The receipt keeps status `COUNTER_OFFERED` after the accept (BR-10 note); its `accepted_qty_kg`, the purchase order and the payout are unchanged.

**Failure mode if unenforced.** Goods a warehouse accepted never become stock: nothing can sell, allocate, transfer or trace them, and the farmer's lot is paid against stock that the ledger says does not exist. Or the opposite: one receipt stocked twice, or a lot priced under negotiation sold before the farmer agreed.

**Test contract.** (`apps/api/src/modules/goods-receipts/goods-receipts.batch.test.ts`, real PostgreSQL; the same-transaction unit tests in `goods-receipts.test.ts`)
- `BR-106a` An `ACCEPTED` check creates one batch: `BATCH-<current year>-<6+ digits>`, the inspector grade (not the listed one), the accepted quantity, `qty_available` filled by the ledger, the purchase-order cost with the price adjustment not applied, the given expiry and storage location; one `RECEIPT` row with the receipt reference; the response carries the batch.
- `BR-106b` `PARTIALLY_ACCEPTED` stocks the accepted quantity only; an omitted `expiryOn` leaves `expiry_on` NULL.
- `BR-106c` `REJECTED` stocks nothing: no batch, no ledger row, no batch audit row; `batch` is `null`.
- `BR-106d` One `inventory.batch.assign` audit row (the admin, the warehouse, code, receipt, grade, quantity) and the BR-12 allocation summing to the batch quantity.
- `BR-106e` A receipt that already has a batch is 409 `CONFLICT`; the check, the receipt status and the audit roll back together.
- `BR-106f` Codes come from the sequence: a later receipt gets a higher number.
- `BR-106g` An accepted check at grade `REJECT` stocks nothing.
- `BR-106h` The receipt read returns `batchId` and `batchCode`.
- `BR-106i` Sending the quality counter-offer creates no batch.
- `BR-106j` The farmer's accept stocks one batch: QC grade, expiry and storage location, the offer quantity, the purchase-order cost (not the offer price), one `RECEIPT` row, one `SYSTEM` audit row naming the offer.
- `BR-106k` Replaying the accept's `Idempotency-Key` stocks nothing twice.
- `BR-106l` A farmer reject stocks nothing.
- `BR-106m` An offer quantity above the received gross quantity is stocked at the gross quantity.
- `BR-106n` A lot already stocked by its check is not stocked again when a later counter-offer on it is accepted.
- `BR-106o` A counter-offer on a receipt with no quality check stocks nothing on accept.
- `BR-106` (unit) The batch, ledger row, allocation and both audit rows run on the quality check's transaction executor; a failing batch insert fails the whole check.

---

### BR-107 — A physical stock count never edits the ledger; its variance becomes a stock adjustment that someone else approves
| | |
|---|---|
| **Source** | Derived rule (not client-signed): Requirements v1.0 §6.2 ("physical stock verification, count vs system") and the `stock_verifications` model of `0005_warehouse_inventory.sql`; no screen or detailed requirement exists. Previously row 15 of "Rules NOT enforced in Track 1" |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/stock-verifications/`; `stock_verifications` (0005, unique `adjustment_id` from 0071); hands off to BR-37 |
| **Scope** | Track 1 |

**Rule.**
1. **Record** `POST /admin/stock-verifications` needs `inventory.stock_verification.perform` (Sub admin `own`, the rest `all`) and an `Idempotency-Key`. The body names one batch and the physically counted kilograms (`countedQtyKg`, a non-negative decimal string, at most 3 decimals) with optional notes (1-1000). The server snapshots the batch's ledger-derived balance (`qty_available`, read under a share lock) as `systemQtyKg`; the database generates `varianceKg` = counted - system. Only batch-level counts are recorded (UNCONFIRMED: the table also allows a warehouse-level row, which has no meaningful system figure across crops).
2. A count NEVER moves stock and never writes `stock_ledger`. A count equal to the system figure is stored `RECONCILED` (nothing to reconcile); any other count is `RECORDED` (UNCONFIRMED).
3. **Raise** `POST /admin/stock-verifications/{id}/adjustment` needs `inventory.stock_adjustment.create` (what it creates is a stock adjustment) and an `Idempotency-Key`, and works only on a `RECORDED` count with a non-zero variance and no adjustment yet (else 409 `INVALID_STATE_TRANSITION`). In ONE transaction it creates a `PENDING` `COUNT_CORRECTION` stock adjustment of exactly `varianceKg` on the same batch (all BR-37 creation checks apply, including 409 `STOCK_UNAVAILABLE` when stock has since left the batch), links it as `adjustment_id` (one adjustment per count, unique index) and marks the count `RECONCILED` (UNCONFIRMED: "reconciled" means the variance is in the adjustment workflow, not that it was approved; the response carries `adjustmentStatus` so a client can tell). The stock moves only when an admin other than the raiser approves that adjustment (BR-37a/b).
4. `DISPUTED` is a legal stored status but no route writes it yet (UNCONFIRMED: no dispute workflow is specified).
5. Reads `GET /admin/stock-verifications` and `/{id}` need `inventory.stock_verification.perform` (no view code exists). A Sub admin sees only its warehouse: another warehouse's count and an unknown id are the same 404, another `warehouseId` filter is an empty page, never 403 (BR-30). Filters: `status`, `warehouseId`, `batchId`, `hasVariance`; pages of 1-100. No response carries a farmer id (BR-16).
6. Recording and raising each write one audit row in the same transaction (`inventory.stock_verification.perform`, `inventory.stock_verification.reconcile`), masked: ids, quantities, variance, status and adjustment id, never the notes (BR-35).

**Failure mode if unenforced.** A counter "fixes" the ledger to match the shelf and the ledger stops being evidence (BR-37), a variance is silently written off by the person who found it, a Sub admin counts another warehouse, or a retried count is recorded twice.

**Test contract.** (`apps/api/src/modules/stock-verifications/stock-verifications.test.ts`)
- `BR-107a` Body and query validation: decimal-string non-negative counts, strict bodies, `hasVariance`, paging.
- `BR-107b` Recording snapshots the ledger balance and derives the variance, writes no ledger row and no adjustment; a matching count is `RECONCILED`, any other `RECORDED`; `Idempotency-Key` required and a replay records once.
- `BR-107c` Scope: a Sub admin counts and reads only its warehouse; another warehouse's batch or count is the same 404 as an unknown id; another warehouse filter is an empty page.
- `BR-107d` Raising creates one `PENDING` `COUNT_CORRECTION` equal to the variance in the same transaction, links it and reconciles the count; a zero-variance, reconciled, disputed or already-linked count is 409 `INVALID_STATE_TRANSITION` and writes nothing.
- `BR-107e` One masked audit row per record and raise (no notes); replaying a raise writes nothing twice.
- `BR-107f` 401 without a token; 403 for farmer, customer and Farmer Admin on every route.

---

### BR-108 — The admin farmer directory and profile are scope-confined, masked, locked-field-aware and audited
| | |
|---|---|
| **Source** | Added 2026-10-23 for the admin farmer screens as a derived rule and approved as a whole by the owner the same day: Requirements v1.0 §6.1 (Farmers Management rows), Matrix §2; grants in `docs/rbac.json` (`farmer.profile.view_all`, `farmer.profile.edit`, `farmer.profile.edit_locked_field`, `farmer.document.view`, `farmer.document.verify`, `farmer.bank_account.view`, `farmer.subscription.view_tier_limits`); no detailed requirement or screen spec exists |
| **Status** | LOCKED (owner-approved 2026-10-23; the specifics under *UNCONFIRMED defaults* below were not addressed by the owner and remain implementer defaults) |
| **Layer** | Server-side, `apps/api/src/modules/admin-farmers/` |
| **Scope** | Track 1 |

**Rule.**
1. **Directory** `GET /admin/farmers`: cursor pages (newest first), filters `q` (name or mobile substring), `status` (account status), `zoneId`, `ratingTier` combined with AND.
2. **Scope is a WHERE clause.** SUPER_ADMIN, TOHFA_ADMIN and MAIN_WH_ADMIN (no scope dimension, `view`) see every farmer; a FARMER_ADMIN only farmers whose CURRENT zone (`farmers.zone_id`) is one of its assigned zones (`user_roles.zone_id`); a SUB_WH_ADMIN only farmers whose zone belongs to its warehouse; a FARMER (which holds a grant only on `farmer.document.view`, `own`) only itself. FARMER holds `none` on `farmer.profile.edit` and `farmer.subscription.view_tier_limits` (owner decision 2026-10-23), so it cannot reach even its own row through `PATCH /admin/farmers/{id}` or `GET /admin/farmers/{id}/subscription` (403); it uses `/farmers/me*`. The same filter as `GET /admin/farmers/{id}/rating` (`farm-ratings.repo.ts`). A farmer outside scope is absent from a list (empty page, never 403) and is the same 404 as a missing farmer on every `/admin/farmers/{id}*` route.
3. **Profile** `GET /admin/farmers/{id}`: land locations are the farmer's live `farms` rows with their live `plots` (one operation, several locations); a certification summary; the overall rating with its tier resolved at read time from `rating_tier_config` (BR-04a, never a literal). Aadhaar only as `aadhaarLast4` (BR-33b).
4. **Edit** `PATCH /admin/farmers/{id}`: `mobile`, `aadhaarLast4` and `aadhaar` are locked (BR-33). Without `farmer.profile.edit_locked_field` any of them is 403 `FIELD_LOCKED` and nothing is applied. `aadhaar` (a full number) is always refused (422 for a SUPER_ADMIN): it is never stored. A real change writes one `farmer.profile.edit` audit row in the same transaction with before/after images (Aadhaar last 4 only) and the changed field names; a no-op writes nothing.
5. **Documents** `GET /admin/farmers/{id}/documents` lists live `farmer_documents` rows with 15-minute signed read URLs, never storage keys. `POST .../documents/{docId}/verify` sets VERIFIED with the acting admin and time, under a row lock. **Verifying an already VERIFIED document is a no-op**: 200 with the document unchanged (original verifier and time kept) and no audit row. A real verification writes one `farmer.document.verify` audit row in the same transaction. A document of another farmer is 404.
6. **Payout destinations** `GET /admin/farmers/{id}/bank-accounts`: account number masked to the last 4 digits; the provider token is never returned (BR-53a). Reads are not audited (BR-35 and BR-53 audit mutations only).
7. **Subscription** `GET /admin/farmers/{id}/subscription`: free-tier limits are null ("not configured") while `system_config.free_tier_limits_enabled` is not `true`, whatever the placeholder `free_tier_listing_limit` holds (BR-14). No number is invented by this endpoint.
8. Nothing here changes a customer-facing response (BR-16).

**UNCONFIRMED defaults.** `status` filters the account status (`users.status`), not the application status. `zoneId` is not editable through the profile PATCH (zone reassignment changes Farmer Admin scope and has no rule yet). A mobile change does not revoke the farmer's sessions (not specified). FARMER still holds `own` on `farmer.document.view`, so it can list its OWN documents through `GET /admin/farmers/{id}/documents` (the owner's 2026-10-23 tightening named only the edit and subscription codes). The Farmer Admin's zone confinement comes from its role's `zone_id` scope dimension (`scopedWhere`), not from an `OWN_ZONE_ONLY` predicate: `docs/rbac.json` attaches no predicate to these codes.

**Failure mode if unenforced.** A Farmer Admin browses farmers of other zones, a TOHFA Admin swaps a farmer's login mobile (account takeover), an Aadhaar or account number leaks into an admin response or an audit image, a double click records two verifications, or an admin screen shows a free-tier limit nobody agreed to.

**Test contract.** (`apps/api/src/modules/admin-farmers/admin-farmers.test.ts`)
- `BR-108a` Scope: the SQL filter per role; a Farmer Admin gets an empty page / 404 for a farmer of another zone, never 403; Main sees all, Sub only its warehouse's zones.
- `BR-108b` Directory filters, keyset paging and query validation.
- `BR-108c` Profile: land locations from `farms`/`plots`, certification summary, Aadhaar last 4 only.
- `BR-108d` Locked fields and the audited edit (with BR-33a, BR-35).
- `BR-108e` Document list and the idempotent, audited verify.
- `BR-108f` Payout destinations masked, unaudited reads.
- `BR-108g` Permission wiring: 401 without a token, 403 for roles holding `none`; a FARMER is 403 on the edit and subscription routes even for its own row.
- Also: `BR-04a` (tier from config), `BR-14b` (limits null while the gate is off), `BR-16` (catalog serializer unchanged), `BR-33a`/`BR-33b`.

---

### BR-109 — Role definitions are read-only data synced from rbac.json
| | |
|---|---|
| **Source** | Derived rule (not client-signed, added 2026-10-23): Matrix §10 `View role definitions` (`role.definition.view`); `db/seed/002_permissions.js` |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/roles/` |
| **Scope** | Track 1 |

**Rule.**
1. `GET /roles` and `GET /roles/{code}` read the `roles`, `permissions` and `role_permissions` tables (synced from `docs/rbac.json` by the seed), never a copy in code. Each role carries its code, name, hierarchy level, scope dimension, summary and its granted permissions with their scope and, for `conditional`, the predicate. A grant of `none` is omitted.
2. An unknown role code is 404.
3. Role definitions are not warehouse, zone or farmer rows: every role holding `role.definition.view` (SA/TA `all`; FA/MW/SW `view`) reads the same list. There is no write route here other than BR-300's grant editing (`role.permission.edit`, SUPER_ADMIN only); since BR-300 each grant also says whether it is an in-app override and its `docs/rbac.json` default.

**Failure mode if unenforced.** An admin screen shows grants that differ from what the server enforces, or a farmer or customer reads the platform's authorization map.

**Test contract.** (`apps/api/src/modules/roles/roles.test.ts`)
- `BR-109a` The response is built from the permission tables (a changed grant row changes the response) and omits `none` grants.
- `BR-109b` An unknown code is 404.
- `BR-109c` Permission wiring: 401 without a token; 403 for FARMER and CUSTOMER; GET only, plus the two BR-300 write routes.

---

### BR-110 — Disabling an admin account is hierarchical, never self, never the last Super Admin, idempotent and revokes every session
| | |
|---|---|
| **Source** | Derived rule (not client-signed, added 2026-10-23): Matrix §10 `Disable admin account` (`admin.account.disable`, predicate `LOWER_ROLES_ONLY`); BR-28 (hierarchy); BR-35 (audit) |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/admin-accounts/` |
| **Scope** | Track 1 |

**Rule.**
1. `POST /admin/accounts/{id}/disable` targets an admin account: a live user of type ADMIN with at least one live role assignment. Anything else is 404.
2. **No self-disable.** An admin may not disable their own account, whatever their grant (403, nothing written).
3. **Hierarchy.** SUPER_ADMIN holds `all`. TOHFA_ADMIN and FARMER_ADMIN hold `conditional` with `LOWER_ROLES_ONLY`: the target's highest-authority role level must be numerically greater than the actor's level (equal or higher is 403, nothing written). MAIN_WH_ADMIN and SUB_WH_ADMIN hold `none`.
4. **Last Super Admin.** Disabling the only remaining ACTIVE SUPER_ADMIN is 409 `CONFLICT` (UNCONFIRMED safety default; with rule 2 in place it is a defence in depth, reachable only by an actor whose own account is no longer active).
5. **Idempotent.** An already DISABLED account is 200 with its state unchanged and no audit row.
6. A real disable sets `users.status = DISABLED` with `disabled_at`, `disabled_by`, `disabled_reason`, revokes every live session and refresh token, and writes one `admin.account.disable` audit row with before/after images, all in one transaction. After commit, access tokens issued before the disable are rejected (the per-user invalidation stamp of `auth/tokenInvalidation.ts`, fail-open on a Redis outage).

**Who may disable: owner-confirmed 2026-10-23.** The `docs/rbac.json` grants of `admin.account.disable` are confirmed exactly as written: SUPER_ADMIN `all`; TOHFA_ADMIN and FARMER_ADMIN `conditional` under `LOWER_ROLES_ONLY`; MAIN_WH_ADMIN and SUB_WH_ADMIN `none`. With the role levels a TOHFA_ADMIN may disable FARMER_ADMIN, MAIN_WH_ADMIN and SUB_WH_ADMIN accounts, and a FARMER_ADMIN (level 3) may disable SUB_WH_ADMIN (level 4) accounts and nothing else. The permission's former `source` note ("TA/MW restricted to roles below their own"), which contradicted the grants, was reworded on 2026-10-23 to record this decision; no grant changed. *Open contradictions* #30 is resolved. Rule 4 (last Super Admin) remains an UNCONFIRMED safety default. No reactivation route exists for admin accounts (BR-34 covers farmers only).

**Failure mode if unenforced.** A TOHFA Admin locks out the Super Admin, an admin locks themselves out, the platform is left with no active Super Admin, a disabled admin keeps a working session, or a retried request records two disables.

**Test contract.** (`apps/api/src/modules/admin-accounts/admin-accounts.test.ts`)
- `BR-110a` An admin disabling their own account is 403 and nothing is written.
- `BR-110b` `LOWER_ROLES_ONLY`: a conditional actor disabling an equal or higher account is 403; a lower one succeeds; SUPER_ADMIN may disable another SUPER_ADMIN.
- `BR-110c` Disabling the last ACTIVE SUPER_ADMIN is 409.
- `BR-110d` An already DISABLED account is a 200 no-op with no audit row.
- `BR-110e` A real disable revokes sessions and refresh tokens and writes one audit row in the same transaction; access tokens are invalidated after commit.
- `BR-110f` A non-admin or missing user is 404; permission wiring (401, 403 for MAIN/SUB/FARMER/CUSTOMER).

---

### BR-111 — Tier thresholds are replaced as a whole, contiguous generation covering 0-100
| | |
|---|---|
| **Source** | Derived rule (not client-signed, added 2026-10-23): BR-04 (tiers are data in `rating_tier_config`, one scale for farm ratings and audits); `farmer.rating.configure_tiers` and `audit.tier.configure_thresholds` (SUPER_ADMIN only) |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/tier-config/` |
| **Scope** | Track 1 |

**Rule.**
1. `PATCH /admin/rating-tiers` (`farmer.rating.configure_tiers`) and `PATCH /admin/audit-tier-thresholds` (`audit.tier.configure_thresholds`) both write `rating_tier_config`, the single store BR-04 assigns to farm-rating and audit tiers. They differ only in permission and audit action code.
2. The body names `POOR`, `MODERATE`, `GOOD`, `EXCELLENT` once each, in that order. Bands are `minScore` inclusive, `maxScore` exclusive, null unbounded: the first `minScore` is 0, each `maxScore` equals the next `minScore`, every non-last band has `minScore < maxScore`, the last band has `maxScore` null and `minScore` <= 100, scores have at most 2 decimals. Otherwise 422 `VALIDATION_FAILED` and nothing is written.
3. The write is a new generation effective today (`effective_from = CURRENT_DATE`); a second change the same day replaces today's generation; earlier generations are never modified. Labels default to the current generation's, colours are carried forward. The threshold values themselves are never literals in the service.
4. Bands identical to the current generation are a no-op (200, no write, no audit row). A real change writes one audit row with before/after band images in the same transaction.

**Failure mode if unenforced.** A gap leaves some scores with no tier, an overlap gives one score two tiers, or an edit rewrites history so past tiers can no longer be explained.

**Test contract.** (`apps/api/src/modules/tier-config/tier-config.test.ts`)
- `BR-111a` Gaps, overlaps, a first band not at 0, a bounded last band, a wrong tier order and empty bands are 422 and write nothing.
- `BR-111b` A valid body writes today's generation, and the tier a score maps to follows it (BR-04a); earlier generations are unchanged.
- `BR-111c` Identical bands are a no-op; a real change writes one audit row with before/after, with the endpoint's own action code.
- `BR-111d` Permission wiring: SUPER_ADMIN only on both routes.

---

### BR-112 — Admin accounts are created one role at a time, by the role's own create permission, with no credential
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-23) implementing BR-28 (LOCKED) for `POST /admin/accounts`; owner decisions 2026-10-23: the first credential is "kept as it is" (the BR-81 Sub Warehouse Admin mechanism), and a new Farmer Admin is bound to exactly one zone at creation |
| **Status** | DERIVED (the two owner decisions above are approved; items marked UNCONFIRMED are implementer defaults) |
| **Layer** | Server-side, `apps/api/src/modules/admin-accounts/` |
| **Scope** | Track 1 |

**Rule.**
1. `POST /admin/accounts` creates one SUPER_ADMIN, TOHFA_ADMIN, FARMER_ADMIN or MAIN_WH_ADMIN account. The route admits a caller holding any `admin.*.create` code; the service then requires the code for the requested role (`admin.<role>.create`) from the caller's resolved grants. Lacking it is 403 `FORBIDDEN` and writes one `DENIED` audit row (BR-28b, BR-35b) in its own transaction; nothing else is written. With `docs/rbac.json` this is exactly the BR-28 table. `LOWER_ROLES_ONLY` is evaluated too and only bites if a create grant becomes `conditional`.
2. `role: SUB_WH_ADMIN` is 422 `VALIDATION_FAILED` on `body.role`, pointing at `POST /admin/sub-warehouse-admins` (BR-81); the two paths are never duplicated.
3. A FARMER_ADMIN names exactly one `zoneId` (missing is 422); any other role naming one is 422. The zone must exist, be live and active (422 otherwise).
4. Credential: the account is `ACTIVE` with no password, exactly as BR-81a; it signs in only after the forgot-password / reset-password flow. No credential is generated, returned or logged. A taken mobile is 409 and never echoed.
5. Account, admin profile (`created_by` = the creator), one role assignment and ONE audit row (action code = the role's create permission; image = role, zone ids and admin code, never the name or the mobile) are one transaction.

**UNCONFIRMED defaults.** The generated admin code is `ADM-` plus a zero-padded number from one sequence for all four roles (`admin_account_code_seq`, migration 0072). The response carries no mobile (as BR-81).

**Failure mode if unenforced.** A Main Warehouse Admin or TOHFA Admin mints a Super Admin (BR-28), a Farmer Admin is created with no zone and fails every zone-scoped request, or a password is generated and leaked through a response or a log.

**Test contract.** (`apps/api/src/modules/admin-accounts/admin-accounts.test.ts`)
- `BR-28a` Over the 4 roles this endpoint creates x 5 admin actors, exactly the allowed pairs of `creationRules` succeed; every other pair is 403.
- `BR-28b` MAIN_WH_ADMIN creating a SUPER_ADMIN is 403 and one `DENIED` audit row records the attempt; no account is created.
- `BR-112a` SUB_WH_ADMIN is 422 pointing at the sub-admins endpoint; nothing is written.
- `BR-112b` FARMER_ADMIN needs exactly one existing, active zone; other roles may not name one.
- `BR-112c` The account is ACTIVE with no password hash; account, profile, assignment and one masked audit row in one transaction; a taken mobile is 409.
- `BR-112d` Permission wiring: 401 without a token; 403 for FARMER_ADMIN, SUB_WH_ADMIN, FARMER, CUSTOMER at the route.

---

### BR-113 — A Farmer Admin's zones are replaced as a whole, only by Super Admin or TOHFA Admin
| | |
|---|---|
| **Source** | Owner decision 2026-10-23: a new Farmer Admin is bound to exactly one zone (BR-112); more zones are added later only by Super Admin or TOHFA Admin. New permission `admin.farmer_admin.assign_zones` (spec gap, added to `docs/rbac.json` the same day). Scope dimension `zone_id` (`docs/rbac.json` `scopeFilters`) |
| **Status** | DERIVED (who may assign is owner-approved; items marked UNCONFIRMED are implementer defaults) |
| **Layer** | Server-side, `apps/api/src/modules/admin-accounts/`; one live `user_roles` row per (Farmer Admin, zone), migration 0073 |
| **Scope** | Track 1 |

**Rule.**
1. `PUT /admin/accounts/{id}/zones` (`admin.farmer_admin.assign_zones`: SUPER_ADMIN and TOHFA_ADMIN `all`, every other role `none`) takes a non-empty list of distinct zone ids and REPLACES the Farmer Admin's zone set: live FARMER_ADMIN assignments for zones not in the list are ended (`valid_to`), one assignment is added per new zone (`assigned_by` = the actor). Every zone must exist, be live and active (422 otherwise, nothing written).
2. The target must be a live ADMIN user with at least one live FARMER_ADMIN assignment; anything else is 404.
3. **Idempotent.** A list equal (as a set) to the current zones is 200 with no write and no audit row.
4. A real change writes one `admin.farmer_admin.assign_zones` audit row with before/after zone lists in the same transaction. After commit, access tokens issued before the change are rejected (the per-user invalidation stamp), so the next refresh re-reads the zones.

**UNCONFIRMED defaults.** Replace semantics (the owner said "add"; replacing lets the same call also remove a zone, which needs the same authority). A DISABLED Farmer Admin's zones may still be changed. Sessions are not revoked (the refresh path re-reads roles); only access tokens are invalidated.

**Failure mode if unenforced.** A Farmer Admin widens its own zone scope, a zone change leaves a stale token reading a removed zone until it expires, or a retried request records two changes.

**Test contract.** (`apps/api/src/modules/admin-accounts/admin-accounts.zones.test.ts`)
- `BR-113a` Permission wiring: SUPER_ADMIN and TOHFA_ADMIN only; 401 without a token.
- `BR-113b` Empty, duplicate or malformed lists, unknown or inactive zones are 422 and write nothing; a non-Farmer-Admin target is 404.
- `BR-113c` Replace semantics: removed zones ended, new zones added, kept zones untouched; one audit row with before/after; tokens invalidated after commit.
- `BR-113d` An identical list is a no-op (no write, no audit row, no invalidation).

---

### BR-114 — Approving a promotion request moves the role binding once, revokes the target's sessions and is audited
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-23): Requirements v1.0 §5.3 FR-A01 via `docs/rbac.json` `admin.promotion.approve` ("Approve or reject a warehouse admin promotion", SUPER_ADMIN only); owner decision 2026-10-23: create the promotion-request table; BR-28 (hierarchy), BR-35 (audit) |
| **Status** | DERIVED (UNCONFIRMED: no requirement describes the promotion workflow; every specific below is an implementer default, see *Open contradictions* #31) |
| **Layer** | Server-side, `apps/api/src/modules/admin-promotions/`; table `promotion_requests` (migration 0074) |
| **Scope** | Track 1 (approve; create, list, read and reject are BR-117) |

**Rule.**
1. `promotion_requests` holds one request per (target admin, from role, to role) with status `PENDING`, `APPROVED` or `REJECTED`. Both roles are admin roles; `to_role` is SUPER_ADMIN, TOHFA_ADMIN or MAIN_WH_ADMIN and strictly higher (numerically lower level) than `from_role`; a target has at most one `PENDING` request; a decided request names who decided and when. All enforced by table constraints.
2. `POST /admin/promotions/{id}/approve` (`admin.promotion.approve`, SUPER_ADMIN `all`, every other role 403). Unknown id is 404. A request that is not `PENDING` is 409 `INVALID_STATE_TRANSITION` and nothing is written.
3. An actor may not approve a promotion of their own account (403). An actor whose grant is not `all` may not approve a promotion into a role above their own (403; unreachable while only SUPER_ADMIN holds the code).
4. The target must be a live admin account still holding a live `from_role` assignment; otherwise 409 `CONFLICT` (the request is stale) and nothing is written.
5. In one transaction: every live `from_role` assignment of the target is ended, one `to_role` assignment is added (no warehouse, no zone; skipped if already held), the request becomes `APPROVED` with `decided_by`, `decided_at` and the optional note, every live session and refresh token of the target is revoked (as BR-110e), and one `admin.promotion.approve` audit row is written with before/after images. After commit the target's access tokens are invalidated.

**Create path (2026-10-23).** The former gap (no endpoint or permission code to create, list or reject a request, so approve was unusable in production) is closed by BR-117: `POST /admin/promotions` creates the request this rule approves, `GET /admin/promotions[/{id}]` reads them and `POST /admin/promotions/{id}/reject` rejects one.

**Failure mode if unenforced.** A request is approved twice, a stale request promotes an account that has since changed role, a promoted admin keeps a session carrying the old role, or an admin promotes themselves.

**Test contract.** (`apps/api/src/modules/admin-promotions/admin-promotions.test.ts`)
- `BR-114a` Permission wiring: SUPER_ADMIN only; 401 without a token.
- `BR-114b` Unknown id 404; a non-PENDING request is 409 `INVALID_STATE_TRANSITION` with nothing written.
- `BR-114c` Approving your own promotion is 403; a stale request (target no longer holds `from_role`) is 409.
- `BR-114d` A real approval ends the old role, adds the new one, marks the request APPROVED, revokes sessions and refresh tokens, writes one audit row, and invalidates tokens after commit.
- `BR-114e` The table refuses a second PENDING request for the same target, a `to_role` that is not higher than `from_role`, and a non-admin role.

---

### BR-115 — The admin customer list's purchase filters, sort and counts only narrow the visible set and page stably
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-23): the admin mobile customer screens ask for grade, crop, date-range and sort filters and per-customer issue and ticket counts; no requirement defines them. Extends BR-91 and BR-92 |
| **Status** | DERIVED (UNCONFIRMED: the meaning of the filters is an implementer reading, see *Open contradictions* #32) |
| **Layer** | Server-side, `apps/api/src/modules/customers/` (`GET /admin/customers`, `customer.list.view`); no schema change |
| **Scope** | Track 1 |

**Rule.**
1. `crop` (a `crop_master` id), `grade` (a produce grade), `from` and `to` (inclusive Asia/Kolkata days of `orders.placed_at`, real dates, `from <= to`, else 422) keep only customers with at least ONE purchase line matching every filter given, on the same line. A purchase line is an `order_items` row of an order that is neither `PENDING_PAYMENT` nor `CANCELLED` (the `/purchases` definition); for an `own` actor the order must be at one of its warehouses (BR-91g). The customer has no grade of its own: `grade` is the grade of the produce bought.
2. The filters only narrow the BR-91 visible set (BR-91d); `summary` keeps counting the whole visible set (BR-91e).
3. `sort` is an allow-list: `name` (default), `createdAt`, `lifetimeValue`, `totalOrders`, each optionally prefixed `-` for descending. Ties break on the customer id in the same direction. The keyset cursor carries (sort value, id); the default `name` sort keeps the original cursor format. A cursor minted for another sort is 422 `VALIDATION_FAILED`. Nullable keys (`lastActivityAt`) are not offered.
4. Every list item carries `issueCount` (the customer's return requests, confined to the actor's warehouses through the order for `own`, exactly what `/issues` lists) and `ticketCount` (the customer's support tickets, exactly what `/support-tickets` lists). Counts only: no issue or ticket text reaches the list. The same roles hold `customer.list.view`, `customer.issues.view` and `customer.support_history.view` at the same levels in `docs/rbac.json`, so a count reveals nothing its holder could not already list.
5. One SQL statement per page: the counts are scalar subqueries of the list query, never a query per row.

**Failure mode if unenforced.** A Sub admin filtering by crop learns of a customer it cannot see, or of purchases at another warehouse; a sort without the id in the cursor skips or repeats customers across pages; a count that disagrees with the drill-down misleads the admin.

**Test contract.** (`apps/api/src/modules/customers/customers.list-filters.test.ts`)
- `BR-115a` `sort` accepts exactly the eight values (default `name`); `grade` must be a produce grade, `crop` a uuid, `from`/`to` real dates with `from <= to`.
- `BR-115b` The filters keep only customers with one line matching all of them; cancelled and unpaid orders do not count; the date window is the Asia/Kolkata day; for an `own` actor a purchase at another warehouse does not count and an out-of-scope customer never appears; an `all` actor sees every warehouse's purchases.
- `BR-115c` `issueCount` and `ticketCount` equal the lengths of `/issues` and `/support-tickets` for the same actor, for `own` and `all`.
- `BR-115d` Every sort key in both directions, paged one row at a time, returns the same rows in the same order as one full page (ties included); `lifetimeValue` compares numerically; a cursor from another sort is 422.

---

### BR-116 — The admin inventory overview is a read-only aggregate inside the caller's warehouse scope, built from the existing definitions
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-23): owner request for one aggregate behind the admin mobile Main inventory tab; no requirement defines it. Extends BR-30, BR-77, BR-100 and BR-107 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/inventory-overview/` (`GET /admin/inventory/overview`, `inventory.batch.view`); no schema change; thresholds from `system_config` (`alert_batch_expiry_days`, `low_stock_threshold_kg`, seeded by `0052` / the reference seed) |
| **Scope** | Track 1 |

**Rule.**
1. **Permission and scope.** `inventory.batch.view` (Super, TOHFA, Main `all`; Sub `own`; Farmer Admin, Farmer, Customer `none` → 403). The scope is the shared warehouse scope (`warehouseScopeFilter`): `all` sees every live warehouse; a Sub admin sees only its warehouse, so every figure (per-warehouse stock and every count) covers its warehouse only. A scope that is not warehouse-shaped reads zeros and an empty warehouse list, never 403 and never another warehouse's figures (BR-30).
2. **Stock by warehouse.** One row per live (not deleted) warehouse in scope, with `availableQtyKg` = the sum over its `ACTIVE` batches of the BR-100 free shelf (`shelfFreeSql`: `qty_available` minus cart holds and pending UPI counter-sale holds, never below zero), the same definition every availability read uses. A warehouse with no stock is listed with `0.000`.
3. **Near-expiry and low-stock counts** use the BR-77 alert definitions verbatim (the same SQL branches): `nearExpiryBatchCount` = `ACTIVE` batches with stock expiring within `alert_batch_expiry_days` (past expiry included); `lowStockCount` = warehouse + crop + grade groups whose `ACTIVE` stock is below `low_stock_threshold_kg`. They count the condition, not any one admin's dismiss or snooze state. A missing or unusable threshold makes that count `null` (not computed) and echoes `null` as the threshold, never a hard-coded default.
4. **Adjustment and count backlog.** `pendingAdjustmentCount` = stock adjustments `PENDING` (BR-37). `unreconciledVerificationCount` = batch-level stock verifications `RECORDED` (BR-107). `varianceUnreconciledVerificationCount` = those `RECORDED` with a non-zero variance (under BR-107 a `RECORDED` count always has one, so the two agree today; the figure is kept separate so it stays right if that ever changes). `DISPUTED` is never written (BR-107.4): the overview neither queries for nor reports it.
5. A handful of aggregate queries per request, never one per warehouse or batch. Read-only: nothing is written and no audit row. No farmer, batch or customer identifier is returned (BR-16).

**Failure mode if unenforced.** A Sub admin learns another warehouse's stock or backlog from a dashboard; the tab shows stock a counter sale already took; its near-expiry and low-stock badges disagree with the alerts list; or a threshold silently falls back to a number nobody configured.

**Test contract.** (`apps/api/src/modules/inventory-overview/inventory-overview.test.ts`)
- `BR-116a` The query is strict (an unknown parameter is 422); the response key set is pinned, counts are integers or `null`, quantities are three-decimal strings.
- `BR-116b` Per-warehouse stock is the BR-100 free shelf of `ACTIVE` batches: a cart hold and a pending UPI counter sale reduce it, a non-`ACTIVE` batch does not count, and a warehouse with no stock is `0.000`.
- `BR-116c` Near-expiry and low-stock counts follow `alert_batch_expiry_days` and `low_stock_threshold_kg`; changing the config changes the count; a missing or unusable value is `null`.
- `BR-116d` Pending adjustments, `RECORDED` verifications and `RECORDED` non-zero-variance verifications are counted; `APPROVED`/`REJECTED` adjustments and `RECONCILED` counts are not.
- `BR-116e` Scope: a Sub admin's figures exclude another warehouse's batches, adjustments and counts and list only its warehouse; `all` sees all four; a non-warehouse scope reads empty and zero.
- `BR-116f` (BR-107) No query issued by the overview names `DISPUTED`, and the response carries no `DISPUTED` key or value.
- `BR-116g` 401 without a token; 403 for Farmer Admin, Farmer and Customer; 200 for Super, TOHFA, Main and Sub.

---

### BR-117 — Promotion requests are created for a lower admin only, one pending per target, and rejected without any role change
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-23): owner request 2026-10-23 "promotion create path" (approve, BR-114, had nothing to approve); `docs/rbac.json` `admin.promotion.request`, `admin.promotion.view`, `admin.promotion.reject` (spec-gap codes added the same day); BR-28 (hierarchy), BR-35 (audit) |
| **Status** | DERIVED (UNCONFIRMED: who may request, the target roles and the details below are implementer defaults; see *Open contradictions* #31) |
| **Layer** | Server-side, `apps/api/src/modules/admin-promotions/`; table `promotion_requests` (migration 0074, unchanged) |
| **Scope** | Track 1 |

**Rule.**
1. **Permissions.** `POST /admin/promotions` (`admin.promotion.request`) and `GET /admin/promotions`, `GET /admin/promotions/{id}` (`admin.promotion.view`): SUPER_ADMIN and TOHFA_ADMIN `all` (UNCONFIRMED: no requirement says who may request). `POST /admin/promotions/{id}/reject` (`admin.promotion.reject`): SUPER_ADMIN `all` only, mirroring `admin.promotion.approve`. Every other role 403.
2. **Create.** The body is `targetUserId`, `toRole` (SUPER_ADMIN, TOHFA_ADMIN or MAIN_WH_ADMIN, the BR-114 UNCONFIRMED set) and `reason` (1-500 characters after trimming; required, UNCONFIRMED); unknown keys are 422. Checked in this order, each refusal writing nothing: the caller is the target → 403; the target is not a live admin (missing, deleted, not of type ADMIN, or with no live admin role assignment) → 404; `fromRole` is the target's highest-authority live role, derived by the server (two live roles tied at that level, e.g. FARMER_ADMIN and MAIN_WH_ADMIN, → 409 `CONFLICT`); `toRole` not strictly higher than `fromRole` → 422 on `body.toRole`; **LOWER_ROLES_ONLY sanity** against the requester's own role level, whatever its grant level: the target must be strictly below the requester and `toRole` may not be above it → 403 (UNCONFIRMED; a SUPER_ADMIN always passes, a TOHFA_ADMIN may request FARMER_ADMIN/MAIN_WH_ADMIN/SUB_WH_ADMIN → MAIN_WH_ADMIN or TOHFA_ADMIN, never SUPER_ADMIN); the target already has a `PENDING` request → 409 `CONFLICT` (the target row is locked; the partial unique index is the backstop and its violation is also 409). On success the `PENDING` row (`requestedBy` = caller) and one `admin.promotion.request` audit row (after image) are written in one transaction. No role, session or token changes until approval (BR-114).
3. **Reject.** Unknown id → 404; not `PENDING` → 409 `INVALID_STATE_TRANSITION`; the caller is the target → 403. Otherwise, in one transaction, the request becomes `REJECTED` with `decidedBy`, `decidedAt` and the optional note (1-500 characters), and one `admin.promotion.reject` audit row records before/after images. No role, session or token of the target changes. A rejected (or approved) request is never decided again; a new request may then be created for the same target.
4. **Reads.** Newest first on (`createdAt`, `id`) with the opaque keyset cursor (a foreign cursor is 422), filters `status` and `targetUserId`, `limit` 1-100 (default 20). `admin.promotion.view` has no `own` dimension: a scope that is not `all` reads an empty page and 404 by id, never 403. Reads write nothing.

**Failure mode if unenforced.** An admin requests their own promotion, a TOHFA Admin queues a promotion to Super Admin, a peer or senior is "promoted" by a junior, two pending requests for one account race each other to approval, or a rejection silently changes a role.

**Test contract.** (`apps/api/src/modules/admin-promotions/admin-promotions.requests.test.ts`; grants in `apps/api/src/rbac/rbac.test.ts`)
- `BR-117a` Permission wiring: create/list/read SUPER_ADMIN and TOHFA_ADMIN; reject SUPER_ADMIN only; 401 without a token; malformed id, body or query 422 before any SQL.
- `BR-117b` Create validation: schema (toRole set, reason, strict); self 403; non-admin or role-less target 404; `toRole` not higher 422; tied highest roles 409.
- `BR-117c` LOWER_ROLES_ONLY sanity against the requester's role.
- `BR-117d` One `PENDING` per target: 409, including the unique-index race.
- `BR-117e` A create writes the `PENDING` row with the derived `fromRole` and one audit row in the same transaction; no role change; the created request can be approved (BR-114).
- `BR-117f` Reject: 404, 409 for a decided request, 403 for self, `REJECTED` with note and one audit row, no role or token change; approve after reject is 409; a new request may follow.
- `BR-117g` Reads: filters, stable keyset paging, 404 for an unknown id, empty/404 for a non-`all` scope with no SQL.

---

### BR-118 — Warehouse intake and order fulfilment writes are idempotent (Idempotency-Key)
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): `docs/openapi.yaml` `IdempotencyKeyHeader` (`required: true`) on these six POSTs; root `CLAUDE.md` §2.4. Specification gap closed: the header was declared on all six but ignored by the server. The contract is BR-68's, unchanged. |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/http/idempotency.ts` over `idempotency_keys` (`0045_listing_idempotency.sql`), used by `goods-receipts.service.ts` and `orders/fulfilment.service.ts` |
| **Scope** | Track 1 |

**Rule.** `POST /admin/goods-receipts`, `POST /admin/goods-receipts/{id}/quality-check`, `POST /admin/goods-receipts/{id}/counter-offer`, `POST /admin/orders/{id}/pack`, `POST /admin/orders/{id}/dispatch` and `POST /admin/orders/{id}/verify-otp` require an `Idempotency-Key`. A missing or blank key is 422 `VALIDATION_FAILED` naming `header.Idempotency-Key`, and nothing is written. The key is claimed first, inside the same transaction as the operation, so a replay of the same request by the same user returns the original status and body and writes nothing: no second goods receipt, quality check, inventory batch, `RECEIPT` stock-ledger row or channel allocation (BR-106, BR-37, BR-12), no second counter-offer round (BR-11), no second `order_status_history` row, no second audit row (BR-35), no OTP attempt and no repeated notification or order event. A replayed quality check is not the "already checked" 409 and a replayed pack, dispatch or verify-otp is not `INVALID_STATE_TRANSITION`. The same key with a different request (body, target id or operation) is 409 `IDEMPOTENCY_KEY_REUSED` and writes nothing. A refused attempt (any 4xx or 5xx) is not remembered and the key stays usable; a wrong OTP still counts its attempt (BR-20) because the attempt counter is written outside the refused transaction. Keys are scoped to the acting user and retained 24 hours.

**Known client gap.** The mobile admin app sends the header on all six. The admin-web goods-receipt and fulfilment services do not send it yet, so those admin-web actions are refused 422 until they do (client follow-up, not a server default).

**Failure mode if unenforced.** A retry after a dropped response on a weak warehouse connection records a second goods receipt for one delivery, a second quality check and a second stock batch for one lot (double the sellable stock, and a farmer apparently paid for twice the produce), opens a second counter-offer round, or turns a pack or a handover that succeeded into a spurious 409 that the admin reads as a failure.

**Test contract.** (`apps/api/src/modules/goods-receipts/goods-receipts.idempotency.test.ts`, `apps/api/src/modules/orders/fulfilment.idempotency.test.ts`)
- `BR-118a` A missing or blank key on each of the six operations is 422 `VALIDATION_FAILED` naming `header.Idempotency-Key`; nothing is written.
- `BR-118b` A replay with the same key and request returns the identical status and body and leaves exactly one effect: one receipt and one audit row; one quality check, one batch, one `RECEIPT` ledger row and one batch audit row; one counter-offer round; one `order_status_history` row and one audit row per pack, dispatch and verify-otp, with the OTP attempt counter unchanged.
- `BR-118c` The same key with a different body or a different target is 409 `IDEMPOTENCY_KEY_REUSED`; nothing more is written.
- `BR-118d` A refused attempt is not remembered: a wrong OTP counts one attempt and its key can be used again.

---

### BR-119 — The admin purchase-order and goods-receipt reads carry crop and people names and the receipt's quality check, inside the unchanged scope
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): owner request "Group C" for the Sub/Main Warehouse Admin mobile intake screens (C1 crop names, C2 quality-check block and names); `docs/rbac.json` `purchase.order.view`, `inventory.goods_receipt.record` (existing codes, unchanged); BR-30 (scope), BR-16 (customer anonymity, not touched) |
| **Status** | DERIVED |
| **Layer** | Server-side read models: `apps/api/src/modules/purchase-orders/purchase-orders.repo.ts`, `apps/api/src/modules/goods-receipts/goods-receipts.repo.ts` / `.service.ts` |
| **Scope** | Track 1 |

**Rule.**
1. **Crop name (C1).** Every purchase order the admin API returns carries `cropName` (`crop_master.name`): the list row (already, BR-30 note), `GET /admin/purchase-orders/{id}`, and the `purchaseOrder` of the listing approval response. Each goods receipt nested in the purchase-order detail carries the same `cropName`. Joined in the query that reads the rows (`LEFT JOIN crop_master`), never looked up per row; `null` when the crop row is missing, never a dropped row.
2. **Receiver name (C2).** Every goods receipt the admin API returns (`GET /admin/goods-receipts`, `GET /admin/goods-receipts/{id}`, the create response) carries `receivedByName` (`users.full_name` of `received_by`, `LEFT JOIN`, `null` when missing). Admin-only surface, so a staff name is not a BR-16 leak.
3. **Quality-check block (C2).** `GET /admin/goods-receipts/{id}` carries `qualityCheck`: the receipt's latest quality check with its five items (`assignedGrade`, `listedGrade`, `outcome`, quantities, `defectNotes`, `checkedBy`, `checkedByName`, `checkedAt`, `items`, and the BR-120 additions), or `null` when the receipt has not been checked. It is read only after the receipt itself passed the scope filter, so it adds no new path to another warehouse's data. The list rows do not carry it (one detail read, never N per page).
4. **Scope unchanged.** The filters are exactly BR-30's: another warehouse's purchase order or receipt is the same 404 as an unknown id; a list outside the scope is empty. No response here is a customer response; nothing in BR-16's allow-list changes.

**Failure mode if unenforced.** The intake screens show ids instead of crops and people, or fetch a name per row; or the quality check a Sub admin recorded cannot be shown back, so the next admin re-inspects or approves blind.

**Test contract.** (`apps/api/src/modules/purchase-orders/purchase-orders.test.ts`, `apps/api/src/modules/goods-receipts/goods-receipts.read-model.test.ts`)
- `BR-119a` Purchase-order detail and each nested receipt carry `cropName` from one joined query per read (no per-row lookup); `null` when the crop is missing; the BR-30 scope still hides another warehouse's order.
- `BR-119b` The approval response's `purchaseOrder` carries `cropName` (the insert and the existing-order read join the crop).
- `BR-119c` A receipt read and list rows carry `receivedByName`.
- `BR-119d` A receipt read before its check has `qualityCheck: null`; after the check it returns the recorded check with five items, `checkedBy` and `checkedByName`; another warehouse's receipt is still 404 for a confined Sub admin.

---

### BR-120 — A quality check breaks its rejected quantity into damaged and spoiled, grades each point's condition, records a crop mismatch and a structured rejection reason, without changing what is stocked
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): owner request "Group C" C3 for the Sub Warehouse Admin quality-check screen (damaged / spoiled quantities, graded condition levels, delivered-crop mismatch, rejection reason codes, documented `items[]`); extends BR-106 (stocking unchanged) and BR-118 (idempotency unchanged); `docs/rbac.json` `inventory.quality_check.perform` (existing code) |
| **Status** | DERIVED (every value set below is UNCONFIRMED: an implementer default awaiting the owner) |
| **Layer** | Server-side: `apps/api/src/modules/goods-receipts/` (`qualityCheckCreateBody`, `recordQualityCheck`); `quality_checks` / `quality_check_items` columns and CHECK constraints of `db/migrations/0076_quality_check_breakdown.sql` |
| **Scope** | Track 1 |

**Rule.** On `POST /admin/goods-receipts/{id}/quality-check`, every addition is optional, so a request without them behaves exactly as before:
1. **Damaged and spoiled are a breakdown of the rejected quantity.** `damagedQtyKg` and `spoiledQtyKg` (Quantity strings, at most 3 decimals, non-negative; omitted means `0.000`) name the parts of `rejectedQtyKg` that were physically damaged or spoiled; the rest of the rejected quantity is rejected for other reasons. The server refuses (422 `VALIDATION_FAILED`, nothing written) `damagedQtyKg + spoiledQtyKg > rejectedQtyKg`, compared in integer grams, never as floats. With the existing `acceptedQtyKg + rejectedQtyKg <= grossQtyKg` this keeps accepted + damaged + spoiled within what was received. The database enforces the same (`quality_checks_breakdown_chk`).
2. **Stock is unchanged (BR-106).** The batch is created exactly as before, for `acceptedQtyKg` only. Damaged and spoiled quantities are never stocked, never written to `stock_ledger`, never change the receipt's `accepted_qty_kg` / `rejected_qty_kg` (which stay as given), the purchase order or a payout.
3. **Condition levels.** Each `items[]` point may carry `condition`, one of `EXCELLENT`, `GOOD`, `FAIR`, `POOR`, `UNACCEPTABLE` (UNCONFIRMED set; stored in `quality_check_items.condition`, CHECK-constrained). `passed` stays required and is not derived from it, and the two are not cross-checked (UNCONFIRMED).
4. **Crop mismatch.** `actualCropId` names the crop that was actually delivered when it is not the purchase order's crop, with `cropMismatchQtyKg` (> 0, at most `grossQtyKg`), the quantity affected. They come together or not at all (422 otherwise; database CHECK too). An unknown crop, or the purchase order's own crop, is 422. They are STORED ONLY (`quality_checks.actual_crop_id`, `crop_mismatch_qty_kg`): the batch is still created under the purchase order's crop and no quantity moves, because no rule says otherwise (UNCONFIRMED; flagged for the owner: whether mismatched produce should be rejected, stocked under the actual crop, or held).
5. **Rejection reason codes.** `rejectionReasonCode` is one of `BELOW_GRADE`, `PHYSICAL_DAMAGE`, `SPOILAGE`, `PEST_OR_DISEASE`, `MOISTURE_OUT_OF_RANGE`, `FOREIGN_MATTER`, `WRONG_CROP`, `OTHER` (UNCONFIRMED set), stored in `quality_checks.rejection_reason_code` (CHECK-constrained column, not a reference table: the set is part of the HTTP contract and the Zod schema, so a table could not change it without a deploy anyway; the same pattern as `quality_check_items.parameter`). It needs a non-zero `rejectedQtyKg` (422 otherwise). The free-text `rejectionReason` stays as an optional note. A non-zero rejected quantity still needs a reason: the code, the note or `defectNotes` (any one; the code alone now satisfies it). The receipt's `rejection_reason` is the note, else `defectNotes`, else the code.
6. **`items[]` documented and validated strictly.** Exactly 5 points, one per parameter (`APPEARANCE`, `SIZE_UNIFORMITY`, `MOISTURE`, `DAMAGE_PEST`, `FRESHNESS`; a duplicate is 422); `score` integer 0-10; `passed` boolean (required); `measuredValue` a finite number from 0 to 9999999.999 (the `numeric(10,3)` column); `remarks` at most 500 characters; `photoKeys` at most 5; `condition` as in item 3; unknown keys 422.
7. **Read back.** Everything stored is returned on the quality check of the POST response and of the `GET /admin/goods-receipts/{id}` block (BR-119): `damagedQtyKg`, `spoiledQtyKg`, `rejectionReasonCode`, `actualCropId`, `actualCropName`, `cropMismatchQtyKg` and each item's `condition`. The audit row of the check carries them (no free text beyond what it already carried).
8. **Idempotency unchanged (BR-118).** The new fields are part of the request a key is bound to: a replay with the same body returns the original result; the same key with a different breakdown is 409 `IDEMPOTENCY_KEY_REUSED`.

**Failure mode if unenforced.** Damaged or spoiled kilograms are counted on top of the rejected ones and the books show more produce than arrived, or a breakdown silently changes what is stocked; or the warehouse cannot say why a lot was rejected in a form anyone can count, and a wrong-crop delivery disappears into a free-text note.

**Test contract.** (`apps/api/src/modules/goods-receipts/goods-receipts.qc-model.test.ts`)
- `BR-120a` `items[]` validation: five distinct parameters, score, `measuredValue` range, remarks and photo limits, `condition` values, unknown keys.
- `BR-120b` Damaged + spoiled above the rejected quantity is 422 and writes nothing; at or below it is recorded; quantities are decimal strings with at most 3 decimals.
- `BR-120c` Stock is unchanged: with a breakdown the batch, the `RECEIPT` ledger row and the receipt's accepted / rejected quantities equal what the same check without a breakdown produces.
- `BR-120d` A crop mismatch is stored with its quantity and returned with the crop's name; the batch keeps the purchase order's crop; an unknown crop, the order's own crop, a quantity above gross, or one field without the other is 422.
- `BR-120e` A rejection reason code is stored and returned; an unknown code is 422; a code with nothing rejected is 422; a code alone satisfies the reason requirement.
- `BR-120f` The receipt read (BR-119) returns every stored addition, including each item's `condition`; a check without additions reads back zeros and nulls.
- `BR-120g` A replay with the same key and body returns the same result and stocks once; the same key with a different breakdown is 409 `IDEMPOTENCY_KEY_REUSED`.

---

### BR-121 — A goods receipt carries persisted damage and mismatch reports, created OPEN inside the receipt's scope, audited, and never touching stock
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): owner request "Group C" C4 for the Sub Warehouse Admin intake screen (a persisted damage / mismatch report on a receipt); extends BR-30 (scope), BR-35 (audit), BR-118 (idempotency convention of this module); `docs/rbac.json` `inventory.quality_check.perform` and `inventory.goods_receipt.record` (existing codes, unchanged) |
| **Status** | DERIVED (the type set, the status set, the text bounds and "any receipt status" are UNCONFIRMED: implementer defaults awaiting the owner) |
| **Layer** | Server-side: `apps/api/src/modules/goods-receipts/` (`goodsReceiptDiscrepancyCreateBody`, `createDiscrepancy`, `listDiscrepancies`); table `goods_receipt_discrepancies` with its CHECK constraints (`db/migrations/0077_goods_receipt_discrepancies.sql`) |
| **Scope** | Track 1 |

**Rule.**
1. **Endpoints and permissions.** `POST /admin/goods-receipts/{id}/discrepancies` records a report (`inventory.quality_check.perform`: reporting damage or a mismatch on delivered goods is part of inspecting them). `GET /admin/goods-receipts/{id}/discrepancies` lists the receipt's reports (`inventory.goods_receipt.record`, the code every other receipt read uses). No new permission code.
2. **Body.** `type` is one of `QUANTITY`, `QUALITY`, `CROP_MISMATCH`, `DAMAGE`, `OTHER` (UNCONFIRMED set). `expected` and `actual` are required free text, trimmed, 1-200 characters after trimming (UNCONFIRMED bound): what the paperwork said and what arrived, in the inspector's words. `note` is optional, trimmed, 1-500 characters. `status` is optional and, when given, must be `OPEN`, the only status (UNCONFIRMED): the field is accepted so a client may send the documented row shape, but a report can never be created already closed while no resolve step exists. Unknown keys are 422.
3. **Scope.** The receipt must exist and be inside the caller's warehouse scope, narrowed to the assigned warehouses exactly as the receipt detail read (BR-30). Another warehouse's receipt is the same 404 as an unknown id on both POST and GET, and nothing is written. The row's `warehouse_id` is taken from the receipt in the inserting SQL, never from the request, and a composite foreign key keeps it equal to the receipt's warehouse.
4. **Create.** The row is created `OPEN` with `created_by` = the caller, together with one audit row (`inventory.quality_check.perform`, entity `goods_receipt_discrepancy`, after image of the row) in the same transaction (BR-35). A report is accepted whatever the receipt's status (UNCONFIRMED: damage is often found after the quality check). Recording one changes nothing else: not the receipt, its quality check, any batch, the stock ledger, the purchase order or a payout (BR-106 unchanged).
5. **No update path.** There is no endpoint that resolves, edits or deletes a report. That is a specification gap (who closes a report, with what outcome) left for the owner; the status column is CHECK-constrained to `OPEN` until then, so adding a status is a new migration.
6. **Idempotent (BR-118 convention).** Every create on this module requires an `Idempotency-Key`, so this one does too: a missing or blank key is 422 naming `header.Idempotency-Key`; a replay with the same key and request by the same user returns the original body and writes nothing (one report, one audit row); the same key with a different body or receipt is 409 `IDEMPOTENCY_KEY_REUSED`; a refused attempt is not remembered.
7. **Read.** Newest first (`created_at DESC, id DESC`), cursor-paged with the standard envelope (`cursor`, `limit` 1-100 default 20, `page`), keyset on `(created_at, id)` so tied timestamps are neither skipped nor repeated; a cursor this list did not produce is 422. A receipt with no reports is an empty page. Each row carries `createdByName` (admin surface only, not a BR-16 leak).

**Failure mode if unenforced.** A damage or mismatch found at intake survives only as a photo or a chat message and is lost by the next shift; or a Sub admin files a report against another warehouse's receipt (or learns that it exists); or a retried submit on a weak connection files the same report twice; or a client creates a report already marked closed and it never reaches anyone.

**Test contract.** (`apps/api/src/modules/goods-receipts/goods-receipts.discrepancies.test.ts`)
- `BR-121a` Permission wiring: POST needs `inventory.quality_check.perform`, GET `inventory.goods_receipt.record`; 401 without a token; 403 for Farmer, Customer and Farmer Admin; nothing is written.
- `BR-121b` Body validation: the type set; `expected`/`actual` trimmed, required, at most 200; `note` at most 500; `status` only `OPEN`; unknown keys 422.
- `BR-121c` A report on a receipt in scope is stored `OPEN` with the receipt's warehouse and the caller as `createdBy`, with one audit row in the same transaction; the receipt, its quality check and stock are unchanged.
- `BR-121d` Another warehouse's receipt and an unknown id are the same 404 on POST and GET, and nothing is written.
- `BR-121e` The Idempotency-Key is required; a replay returns the same body and writes one row and one audit row; the same key with a different body or receipt is 409 `IDEMPOTENCY_KEY_REUSED`.
- `BR-121f` The list is newest first, pages without skipping or repeating, refuses a foreign cursor, and is empty for a receipt without reports.
- `BR-121g` The database refuses a type or status outside the sets, a blank `expected`/`actual`, and a `warehouse_id` that is not the receipt's.

---

### BR-122 — The admin purchase-order and goods-receipt lists take a literal text search and an Asia/Kolkata day range that only narrow the scoped set
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): owner request "Group C" C5(a) for the Sub/Main Warehouse Admin intake lists (search and date range); extends BR-30 (scope) and follows the BR-115 date-window convention; `docs/rbac.json` `purchase.order.view`, `inventory.goods_receipt.record` (existing codes, unchanged) |
| **Status** | DERIVED (the searched fields and the dated columns are UNCONFIRMED: implementer defaults awaiting the owner) |
| **Layer** | Server-side: `listPurchaseOrdersQuery` / `purchaseOrdersRepo.listPurchaseOrders`, `listGoodsReceiptsQuery` / `goodsReceiptsRepo.listGoodsReceipts`; no schema change |
| **Scope** | Track 1 |

**Rule.** `GET /admin/purchase-orders` and `GET /admin/goods-receipts` accept three more optional query parameters; both queries stay strict (any other key is 422).
1. **`q`** is trimmed and must then be 1-100 characters (422 otherwise). It keeps a row when ANY of these contains it, case-insensitively: purchase orders: the PO number, the farmer's full name, the crop name; goods receipts: the GRN number, the purchase order's number, the farmer's full name, the crop name. It is a literal substring match: `%`, `_` and `\` typed by the user match those characters only (escaped before the `ILIKE ... ESCAPE '\'`), and the value reaches SQL only as a bound parameter, never as SQL text.
2. **`from` / `to`** are real calendar dates (`YYYY-MM-DD`, `2026-02-30` is 422), each optional, inclusive Asia/Kolkata days (the BR-115 convention): a purchase order by `issued_at`, a goods receipt by `received_at` (the timestamps each list already orders and pages by). `from` later than `to` is 422 `VALIDATION_FAILED` on `query.to`.
3. **Only narrowing.** The parameters are ANDed with the existing filters and with the unchanged BR-30 scope filter: they never reveal a row the caller could not already list, and a row outside the scope never matches. A list outside the scope stays an empty page, never 403.
4. **Paging unchanged.** The order and the cursor are the existing ones (newest first by the dated column; the cursor is that timestamp, its format unchanged, so a cursor issued before this change still works). The filters apply on every page, so following `nextCursor` with the same filters visits each matching row once.
5. **Farmer name searchable on receipts.** The farmer's name is not on a receipt row, but every role holding `inventory.goods_receipt.record` holds `purchase.order.view` for the same warehouses (`docs/rbac.json`), and the purchase-order list and detail already name the farmer, so the search reveals nothing its caller could not already read. Admin surface only; no farm name, location, GPS or FMB data is searched or returned (BR-16 untouched).

**Failure mode if unenforced.** A search box that treats `%` as "everything" or injects SQL; a date filter that cuts a day at UTC midnight so a lot received at 00:15 IST is filed under the previous day; a search that reaches another warehouse's lots; or pages that skip or repeat rows once a filter is set.

**Test contract.** (`apps/api/src/modules/goods-receipts/goods-receipts.list-filters.test.ts`)
- `BR-122a` Both queries accept `q`, `from`, `to`: `q` trimmed and 1-100; dates real `YYYY-MM-DD`; `from > to` refused on `to`; unknown keys still refused.
- `BR-122b` Over HTTP a blank `q`, an unreal date or `from > to` is 422 `VALIDATION_FAILED` before any SQL.
- `BR-122c` `q` matches each documented field case-insensitively; `%`, `_` and `\` match literally; an injection string is just text that matches nothing.
- `BR-122d` `from`/`to` are inclusive Asia/Kolkata days of `issued_at` / `received_at` (a row at 00:15 IST belongs to that IST day, not the UTC one).
- `BR-122e` A confined caller never matches another warehouse's rows; an unconfined caller does.
- `BR-122f` With filters set, paging one row at a time returns exactly the full filtered list in order; a cursor in the existing format still works.

---

### BR-123 — A goods receipt may record how many packages arrived and of what kind, both or neither, without touching stock
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): owner request "Group C" C5(b) for the Sub Warehouse Admin intake screen (package count and unit on the receipt); extends BR-118 (idempotency unchanged) and BR-119 (receipt read model); `docs/rbac.json` `inventory.goods_receipt.record` (existing code, unchanged) |
| **Status** | DERIVED (the unit set and the count bound are UNCONFIRMED: implementer defaults awaiting the owner) |
| **Layer** | Server-side: `apps/api/src/modules/goods-receipts/` (`createGoodsReceiptBody`, `createGoodsReceipt`, the receipt reads); `goods_receipts.package_count` / `package_unit` with CHECK constraints (`db/migrations/0078_goods_receipt_packages.sql`) |
| **Scope** | Track 1 |

**Rule.**
1. **Optional, both or neither.** `POST /admin/goods-receipts` accepts `packageCount` (a JSON integer, 1-100000, UNCONFIRMED bound) and `packageUnit` (one of `CRATE`, `BAG`, `SACK`, `BOX`, `BUNDLE`, `TRAY`, `OTHER`, UNCONFIRMED set). They come together or not at all: one without the other is 422 `VALIDATION_FAILED` naming the missing field, and nothing is written. The database enforces the same (`goods_receipts_package_pair_chk`, `goods_receipts_package_count_chk`, `goods_receipts_package_unit_chk`). A request without them behaves exactly as before.
2. **Stored and returned.** They are stored on the receipt and returned on the create response, every list row and the detail read (`null` / `null` when not given, and for every receipt created before this rule). They are part of the create audit row's after image.
3. **Descriptive only.** Packages never change a quantity: not `grossQtyKg`, the quality check, any batch, the stock ledger, the purchase order or a payout (BR-106 unchanged). There is no edit path; a wrong count is recorded as a discrepancy (BR-121).
4. **Idempotency unchanged (BR-118).** The fields are part of the request a key is bound to: a replay with the same key and body returns the original response and writes nothing; the same key with a different (or added, or removed) package value is 409 `IDEMPOTENCY_KEY_REUSED`. A request without them is bound exactly as before this rule, so a key claimed before it still replays.

**Failure mode if unenforced.** The intake screen's crate count is lost, or stored as a count without a unit (12 of what?), or a retry with a corrected count silently replays the first one; or a package count is mistaken for a quantity and moves stock.

**Test contract.** (`apps/api/src/modules/goods-receipts/goods-receipts.packages.test.ts`)
- `BR-123a` Body validation: both optional; the count an integer 1-100000 (a string, 0, a fraction or 100001 refused); the unit set; one without the other refused on the missing field.
- `BR-123b` Over HTTP one without the other is 422 before any SQL.
- `BR-123c` Stored and returned on the create response, the list row and the detail; `null` / `null` when not given; the receipt's quantities and stock are unchanged.
- `BR-123d` A replay with the same key and body returns the same response and writes one receipt; a different, added or removed package value on the key is 409 `IDEMPOTENCY_KEY_REUSED`.
- `BR-123e` The database refuses a count without a unit (and the reverse), a count below 1 and a unit outside the set.

---

### BR-124 — A printable goods receipt note is a derived, read-only JSON document inside the receipt's scope
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): owner request "Group C" C5(c) for a printable GRN on the Sub Warehouse Admin intake screen; mirrors BR-75 (the expense voucher: a derived, read-only JSON document the client prints); extends BR-30 (scope), BR-119 / BR-120 / BR-121 / BR-123 (what the receipt reads already carry); `docs/rbac.json` `inventory.goods_receipt.record` (existing code, unchanged) |
| **Status** | DERIVED (the format, JSON for the client to print rather than a server PDF, and the field set are UNCONFIRMED: implementer defaults awaiting the owner) |
| **Layer** | Server-side: `apps/api/src/modules/goods-receipts/` (`getDocument`, `findDocumentContext`); no schema change |
| **Scope** | Track 1 |

**Rule.**
1. **Endpoint and permission.** `GET /admin/goods-receipts/{id}/document` (`inventory.goods_receipt.record`, the code of every other receipt read). No new permission code.
2. **Scope.** The receipt is read with exactly the scoping of `GET /admin/goods-receipts/{id}` (BR-30, narrowed to the assigned warehouses): another warehouse's receipt is the same 404 as an unknown id. Everything else in the document is read only after that check, so it adds no path to another warehouse's data.
3. **Derived, never stored.** The document is built from the receipt, its purchase order, the latest quality check (BR-119/BR-120), the package fields (BR-123) and the count of its discrepancy reports (BR-121) at read time. Nothing is written and no audit row is added (a read). It carries no generated number or print time of its own, so the same state always yields the same document; the GRN number is the receipt's.
4. **Content.** `documentType` `GOODS_RECEIPT_NOTE`; the GRN number, receipt id and status; the purchase order (id, number); the warehouse (id, code, name); the farmer (id and full name); the crop (id, name); the grade (`listed`, the purchase order's, and `assigned`, the quality check's, `null` before a check); the gross, accepted and rejected quantities and the damaged and spoiled parts (`null` before a check); the packages (`null` when none were recorded); the vehicle number; who received it and when; the batch code once stocked; a quality-check summary (`null` before a check: outcome, assigned grade, rejection reason code, the five points' passed count, inspector id and name, checked at); and the number of discrepancy reports. No price or money field.
5. **No farm identity (BR-16 boundary).** Admin surface only. The farmer appears by id (already on the receipt read) and full name (already on the purchase-order list and detail for every holder of this permission: the same roles hold `purchase.order.view` for the same warehouses in `docs/rbac.json`). No farm name, farm location, district, GPS, FMB data, phone or e-mail is read or returned; the response is an allow-list (strict schema).
6. **Format.** `application/json` with `Cache-Control: no-store` (also on its 404). The client renders and prints it, as it does the BR-75 voucher. A server-rendered PDF is not built: the repository's PDF facility (`pdfkit`, used by invoices and audit reports) could produce one later without changing this contract (UNCONFIRMED: flagged for the owner).

**Failure mode if unenforced.** The printed note shows another warehouse's delivery, leaks the farm's location onto paper that leaves the warehouse, or differs from what the receipt screen shows; or a shared cache keeps a copy of a farmer's delivery.

**Test contract.** (`apps/api/src/modules/goods-receipts/goods-receipts.document.test.ts`)
- `BR-124a` Permission wiring: 401 without a token; 403 for Farmer, Customer and Farmer Admin naming `inventory.goods_receipt.record`; a malformed id 422.
- `BR-124b` The 200 carries `Cache-Control: no-store` and the document as the service built it.
- `BR-124c` Before the quality check: the exact document, with `qualityCheck`, `grade.assigned`, damaged and spoiled `null`, `packages` `null` when none, `discrepancyCount` 0.
- `BR-124d` After a check with a breakdown, packages and reports: the summary, the parts, the packages, the batch code and the report count match what was recorded; nothing is written by the read.
- `BR-124e` Another warehouse's receipt is the same 404 as an unknown id for a confined caller; an unconfined caller reads it.
- `BR-124f` The key set is pinned and no farm name, district or other farm-identifying value appears anywhere in the document.

---

### BR-125 — Storage locations form a per-warehouse tree; a batch is linked to the location it was placed in at quality check; usage is read from the linked batches
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): owner request "Group C" C6 for the Sub/Main Warehouse Admin storage screens (location hierarchy, used kg and batch count per location, a batch linked to its location); extends BR-79 (locations), BR-106 (the batch is placed at quality check only), BR-30 (scope); `docs/rbac.json` `inventory.batch.view`, `warehouse.storage_location.manage`, `inventory.quality_check.perform` (existing codes, unchanged) |
| **Status** | DERIVED (the depth default, the usage definition and the text-plus-link behaviour are UNCONFIRMED: implementer defaults awaiting the owner) |
| **Layer** | Server-side: `apps/api/src/modules/warehouse-ops/storage-locations.*`, `apps/api/src/modules/goods-receipts/` (`recordQualityCheck`, `stockReceipt`); `storage_locations.parent_id`, `inventory_batches.storage_location_id`, `quality_checks.storage_location_id`, `trg_storage_locations_no_cycle` and `system_config.storage_location_max_depth` (`db/migrations/0079_storage_location_hierarchy.sql`) |
| **Scope** | Track 1 |

**Rule.**
1. **Hierarchy.** `POST /warehouses/{id}/storage-locations` accepts an optional `parentId`; `PATCH .../{locationId}` may set it, change it or clear it (`null` makes the location a root). The parent must be a live location of the SAME warehouse (an unknown id and another warehouse's location are the same 422 `VALIDATION_FAILED` on `body.parentId`), must be active (422), and may not be the location itself or one of its descendants (422; `trg_storage_locations_no_cycle` refuses a cycle in the database too, serialised per warehouse). A composite foreign key keeps the parent in the same warehouse in the database.
2. **Level and depth.** `level` is DERIVED at read time (a root is 0, a child is its parent's level + 1), never stored, so it can never disagree with `parentId`. The tree of one warehouse has at most `system_config.storage_location_max_depth` tiers (seeded 4: levels 0-3, UNCONFIRMED; a missing or unusable row falls back to 4 with a logged warning, the BR-102 pattern). Setting a parent that would put the location, or any location under it, at a level of that figure or deeper is 422 on `body.parentId`.
3. **Deactivation is refused while the location is in use.** `PATCH` with `isActive: false` is 409 `CONFLICT` (nothing written) when the location has an ACTIVE child location or when an `ACTIVE` batch with `qty_available > 0` is linked to it; `meta` carries `activeChildCount` and `batchCount`. Reactivating a location whose parent is inactive is 409 `CONFLICT` too, so an active location never sits under an inactive one. There is still no delete route (BR-79).
4. **Usage figures (read only).** Every location returned by the list, the detail, create and update carries `parentId`, `level`, `usedKg` and `batchCount` (the location itself) and `subtreeUsedKg` and `subtreeBatchCount` (the location and all its descendants). `usedKg` is the sum of `qty_available` (the ledger-derived on-hand quantity) of the `ACTIVE` batches with `qty_available > 0` LINKED to the location; `batchCount` counts those batches. This is physical occupancy, NOT the BR-100 `shelf_free` figure: cart holds and pending counter sales are still physically on the shelf (UNCONFIRMED). A batch that carries only free text (`storage_location`) is not counted. The figures are computed in the read query itself (one recursive query per request over the warehouse's locations and its linked batches), never one lookup per row, and are decimal strings with three decimals (`'0.000'` when empty).
5. **Linking a batch (BR-106 unchanged otherwise).** `POST /admin/goods-receipts/{id}/quality-check` accepts an optional `storageLocationId`: a live, ACTIVE location of the receipt's warehouse (else 422 `VALIDATION_FAILED` on `body.storageLocationId`, nothing written). It is stored on the quality check and copied to the batch, on the direct path and on the deferred path of a quality counter-offer (BR-106 item 6). When `storageLocation` (text) is omitted, the batch's text is the location's code; when both are given both are kept as given (UNCONFIRMED: the text may name a bin inside the location). A request with only the text, or with neither, behaves exactly as before: nothing is inferred from the text. Batch reads (`Batch.storageLocationId`, including the quality check's `batch`) carry the link; `storageLocation` stays readable for every batch.
6. **Existing batches.** Migration 0079 links a batch whose text matches exactly ONE live location of its own warehouse by name or by code (trimmed, case-insensitive); every other batch keeps a NULL link and its text. The counts are printed by the migration.
7. **Not built.** Moving a batch to another location after its quality check (BR-106 places it at quality check only); a location filter on the batch list.
8. **Audit.** The create and update audit images (BR-79) also carry `parentId`; `changedFields` names `parentId` when it changed. Nothing here writes `stock_ledger` or a balance column, and no customer response changes (BR-16).

**Failure mode if unenforced.** A rack is filed under a room of another warehouse, a loop makes the tree unreadable, a location holding stock is switched off and its batches become unfindable, or a "used" figure that disagrees with the ledger sends a picker to an empty shelf.

**Test contract.** (`apps/api/src/modules/warehouse-ops/storage-locations.hierarchy.test.ts`)
- `BR-125a` Schemas: `parentId` is an optional UUID on create and a nullable optional UUID on update; the update still needs at least one field.
- `BR-125b` A child gets its parent's level + 1; a parent of another warehouse, an unknown parent and an inactive parent are 422 on `body.parentId` and write nothing.
- `BR-125c` A cycle (itself, or a descendant as the new parent) is 422; the database trigger refuses a cycle written directly.
- `BR-125d` The depth comes from `system_config.storage_location_max_depth`: a parent that would exceed it is 422, also when a whole subtree is moved; lowering the figure takes effect at once.
- `BR-125e` `usedKg` / `batchCount` count the ACTIVE, non-empty linked batches only (not unlinked text, not depleted or written-off batches); the subtree figures roll the descendants up; list and detail agree.
- `BR-125f` Deactivating a location with an active child or a placed batch is 409 `CONFLICT` and writes nothing; reactivating under an inactive parent is 409; otherwise deactivation works as before.
- `BR-125g` A quality check with `storageLocationId` links the batch (the direct path) and copies the code as text when no text was given; a location of another warehouse, an unknown or an inactive one is 422 and nothing is written; text only still works and links nothing.
- `BR-125h` The audit images carry `parentId` and `changedFields` names it.

---

### BR-126 — A transfer receipt carries a TGR number, per-line damage and spoilage within the shortfall, condition, the actual grade and product, and a storage location copied to the destination batch, without changing stock
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): owner request "Group C" C7 for the Sub/Main Warehouse Admin transfer screens; owner rules of 2026-10-26: no `ARRIVED` status, no reject endpoint, no discrepancy resolve or status endpoint (deferred), the discrepancy stays the existing derived flag; extends BR-102 (transfers), BR-120 (the breakdown guard and the condition set), BR-125 (locations); `docs/rbac.json` `transfer.inter_warehouse.view`, `transfer.inter_warehouse.receive` (existing codes, unchanged) |
| **Status** | DERIVED (storing the actual grade and product without acting on them, and the breakdown-of-the-shortfall reading, are UNCONFIRMED: implementer defaults awaiting the owner) |
| **Layer** | Server-side: `apps/api/src/modules/warehouse-transfers/`; `stock_transfers.receipt_number`, `stock_transfer_receipt_number_seq` and the receive-line columns of `stock_transfer_items` with their CHECK constraints (`db/migrations/0080_transfer_receipt_details.sql`) |
| **Scope** | Track 1 |

**Rule.**
1. **Receipt number.** Receiving a transfer gives it a `receiptNumber` `TGR-<year>-<6 digits>` (Asia/Kolkata year) from `stock_transfer_receipt_number_seq`, the `GRN-`/`BATCH-` pattern: one counter across years, never reset, unique. It is set in the statement that marks the transfer `RECEIVED`; every `RECEIVED` transfer has one and no other has (database CHECK). Transfers received before this rule were numbered by the migration in `received_at` order. A replayed receive (BR-102 `Idempotency-Key`) returns the same number and draws none.
2. **Initiator name.** Every transfer the API returns (list rows, detail, create, approve, receive, cancel) carries `initiatedByName` (`users.full_name` of `initiated_by`, joined in the same query, `null` when missing). Admin surface only, not a BR-16 leak.
3. **Damaged and spoiled are a breakdown of the shortfall.** A receive line may carry `damagedQtyKg` and `spoiledQtyKg` (decimal strings, at most 3 decimals, non-negative; omitted means `0.000`): the parts of `qtySentKg - qtyReceivedKg` that arrived damaged or spoiled and were therefore NOT received into stock. `damagedQtyKg + spoiledQtyKg > qtySentKg - qtyReceivedKg` is 422 `VALIDATION_FAILED` on `body.lines.{i}.damagedQtyKg` (integer grams, nothing written); the database enforces the same. So the destination is credited exactly `qtyReceivedKg`, as before (one `TRANSFER_IN` row into a new batch): stock math is unchanged, and a damaged quantity is, like any shortfall, a discrepancy that needs the `receiptNote` (BR-102 item 5). Received lines read back their breakdown (`'0.000'` when none); lines not yet received read `null`.
4. **Condition.** A receive line may carry `condition`, one of the BR-120 levels `EXCELLENT`, `GOOD`, `FAIR`, `POOR`, `UNACCEPTABLE` (CHECK-constrained).
5. **Actual grade and product, stored only.** A receive line may carry `actualGrade` (a grade of the `produce_grade` master set; anything else is 422) and `actualProductId` (a live `crop_master` row, the product; an unknown or deleted one is 422 on `body.lines.{i}.actualProductId`). They are STORED and returned (`actualProductName` joined) but change nothing: the destination batch keeps the source batch's crop and grade, because no rule says otherwise (UNCONFIRMED, flagged for the owner).
6. **Storage location per line.** A receive line may carry `storageLocationId` (a live, ACTIVE location of the DESTINATION warehouse, else 422 on `body.lines.{i}.storageLocationId`) and/or `storageLocation` (text, 1-40 characters). Both are stored on the line and copied to the destination batch (`inventory_batches.storage_location_id` / `storage_location`, BR-125); with only the id, the text is the location's code. A line received as 0 creates no batch, so the location stays on the line only.
7. **Backward compatible.** Every addition is optional: a body of only `itemId` and `qtyReceivedKg` per line behaves exactly as before, and the `Idempotency-Key` binds the body as before (a replay returns the stored response; the same key with an added or changed field is 409 `IDEMPOTENCY_KEY_REUSED`).
8. **Audit.** The receive audit row's after image also carries the `receiptNumber` and, per line, the item id, quantities, breakdown, condition, actual grade and product and location id; never the receipt note or the location text (BR-35).
9. **Not built (owner, 2026-10-26).** No `ARRIVED` status, no `POST /warehouse-transfers/{id}/reject`, no discrepancy resolve or status endpoint. `hasDiscrepancy` stays the derived flag of BR-102 (a line received short).

**Failure mode if unenforced.** Damaged kilograms are counted on top of the shortfall and the books hold more than was sent, or a damaged entry silently changes what the destination is credited; a received load has no document number to file against; or a batch is put away with no record of where.

**Test contract.** (`apps/api/src/modules/warehouse-transfers/warehouse-transfers.receive-details.test.ts`)
- `BR-126a` Schema: the new line fields are optional and strict (decimal strings, the condition set, the grade set, UUIDs, text 1-40); an old body still parses unchanged.
- `BR-126b` A receipt gets `TGR-<year>-<6+ digits>`; a later receipt gets a higher number; before receipt it is `null`; list and detail carry it and `initiatedByName`.
- `BR-126c` Damaged + spoiled above the shortfall is 422 and writes nothing; within it the destination batch and the `TRANSFER_IN` row equal what the same receipt without a breakdown produces; the breakdown reads back.
- `BR-126d` Condition, actual grade and actual product are stored and returned; an unknown product is 422; the destination batch keeps the source crop and grade.
- `BR-126e` A storage location of the destination is copied to the batch (id and text, the code when no text); one of another warehouse, an unknown or an inactive one is 422 and nothing is written.
- `BR-126f` A replay returns the same receipt number and writes nothing twice; the same key with an added field is 409 `IDEMPOTENCY_KEY_REUSED`.
- `BR-126g` The database refuses a breakdown above the shortfall and a `RECEIVED` transfer without a receipt number.

---

### BR-127 — The admin order queue takes a literal text search of the order number and the buyer name that only narrows the scoped set
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): owner request "Group D" D1 for the admin mobile order queue; extends BR-101 (scope) and follows BR-122 (literal search); `docs/rbac.json` `order.list.view_all` (existing code, unchanged) |
| **Status** | DERIVED (the searched fields are UNCONFIRMED: implementer default awaiting the owner) |
| **Layer** | Server-side: `adminOrdersQuerySchema` / `fulfilmentRepo.listAdminOrders`; no schema change |
| **Scope** | Track 1 |

**Rule.** `GET /admin/orders` accepts an optional `q`. It is trimmed and must then be 1-100 characters (422 `VALIDATION_FAILED` otherwise). It keeps an order when its order number, or its buyer's name as the detail names the buyer (BR-99: the registered customer's `users.full_name`, else the counter sale's `walk_in_name`), contains `q` case-insensitively. It is a literal substring match: `%`, `_` and `\` match those characters only (escaped before the `ILIKE ... ESCAPE '\'`), and the value reaches SQL only as a bound parameter. No mobile number (registered or walk-in) is searched: it is buyer PII the list shows only masked (BR-92), and a search on it would let a caller confirm a full number digit by digit. `q` is ANDed with the existing filters and the unchanged BR-101/BR-30 scope filter, so it never reveals an order the caller could not already list; outside the scope the page is empty, never 403. Ordering and the keyset cursor are unchanged, so a cursor issued without `q` still works.

**Failure mode if unenforced.** A search box that treats `%` as "everything" or injects SQL; a Sub admin finding another warehouse's orders by name; or a mobile-number search that turns a masked number back into a full one.

**Test contract.** (`apps/api/src/modules/orders/fulfilment.list.test.ts`)
- `BR-127a` `q` is trimmed; blank, whitespace-only or 101 characters is refused; 100 is accepted.
- `BR-127b` `q` matches the order number, the registered buyer's name and the walk-in name case-insensitively; `%` and `_` match literally; no match is an empty 200 page.
- `BR-127c` A registered or walk-in mobile number (whole, or a run of its digits) matches nothing.
- `BR-127d` A Sub admin's search never matches another warehouse's order (empty 200, not 403); an unconfined caller's does; blank or 101 characters is 422 over HTTP.
- `BR-127e` With `q` set, paging one row at a time returns exactly the full filtered list in order; a cursor issued without `q` still works with it.

---

### BR-128 — The invoice detail names its buyer and the buyer's GSTIN, within the detail's unchanged visibility
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): owner request "Group D" D2; extends BR-36 and BR-30 (visibility unchanged); `docs/rbac.json` `invoice.view_own` (existing code, unchanged) |
| **Status** | DERIVED (reading the buyer LIVE instead of from an issue-time snapshot is UNCONFIRMED: `invoices` has no buyer snapshot column) |
| **Layer** | Server-side: `invoicesRepo.findById` (one query with LEFT JOINs); no schema change |
| **Scope** | Track 1 |

**Rule.** `GET /invoices/{id}` carries two more keys, always present: `buyerName` and `buyerGstin`. When the invoice has a customer, they are that customer's `users.full_name` and `customers.gstin` exactly as stored (GSTIN `null` when none is stored; nothing new is validated). When it has no customer and no farmer, `buyerName` is the walk-in name on its order (a counter sale, BR-86) and `buyerGstin` is `null`. A farmer-side invoice (purchase or payout) has no buyer on this surface: both are `null`, and no farmer name is ever placed in them. The endpoint is shared by every role; its visibility is unchanged (BR-36, BR-30): a customer reaches only their own invoice and so only their own name and GSTIN, a Sub admin only invoices of its warehouse's orders, and any other id is still 404 with the unknown-id body. No farm identity is added (BR-16). Because `invoices` stores no buyer snapshot, the two values are read when the detail is served, so a later profile edit shows on an already-issued invoice; making them immutable needs a migration adding snapshot columns written at issue (open, not done).

**Failure mode if unenforced.** A B2B buyer cannot see the GSTIN its input-tax claim depends on; or the detail leaks another customer's GSTIN or a farmer's name.

**Test contract.** (`apps/api/src/modules/invoices/invoice-buyer.test.ts`)
- `BR-128a` An admin (scope `all`, and a Sub admin of the order's warehouse) reads the customer's name and GSTIN as stored; a customer with none is `null`; the detail key set is the documented one.
- `BR-128b` A customer reads their own name and GSTIN on their own invoice; no farm key at any depth and no farmer name.
- `BR-128c` Another customer's invoice, or one outside a Sub admin's warehouse, is still 404 and names neither buyer nor GSTIN.
- `BR-128d` A walk-in counter-sale invoice names the walk-in buyer with a `null` GSTIN; the walk-in mobile never appears.
- `BR-128e` A farmer purchase invoice has `null` buyer fields for the farmer and for an admin.
- `BR-128f` Read live: a GSTIN added after issue shows on the next read (pins the UNCONFIRMED no-snapshot behaviour).

---

### BR-129 — The read-only customer wallet summary reports total credited and total used, summed from the ledger in integer paise
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-26): owner request "Group D" D4; extends BR-93 (read-only wallet view, same scope); `docs/rbac.json` `customer.wallet.view` (existing code, unchanged) |
| **Status** | DERIVED (which debits count as "used" is UNCONFIRMED: implementer default awaiting the owner; the per-transaction `status` is an owner decision of 2026-10-27, option (c)) |
| **Layer** | Server-side: `customersRepo.findWallet` (SQL aggregates in the same query as the balance); `toWalletTransactionResponse` (`apps/api/src/modules/wallet/wallet.repo.ts`) for the transaction `status`; no schema change |
| **Scope** | Track 1 |

**Rule.** `GET /admin/customers/{customerId}/wallet` carries `totalCredited` and `totalUsed`, both `Money`, always present. `totalCredited` is the sum of every `CREDIT` row of the customer's `wallet_transactions` (TOPUP_CASH, TOPUP_DIGITAL, ORDER_REFUND, credit ADJUSTMENT, and anything else credited). `totalUsed` is the sum of the `DEBIT` rows of type `ORDER_DEBIT` or `SUBSCRIPTION_DEBIT`, the customer paying for something; a debit `ADJUSTMENT` (a correction) and `PAYOUT_DEBIT` (farmer-only) are not usage, and a refund is not netted out of usage (it is a credit). Each row is converted to integer paise (`amount * 100`, exact for `numeric(12,2)`) before it is summed, and the sum is rendered as Money once; no float is involved. Both are 0.00 for a wallet with no rows. The scope is BR-93's, unchanged: an out-of-scope customer is 404 before anything is read. The ledger is only read: no write, no status column, no balance write. `GET /wallets/me` is unchanged.

**Per-transaction `status`: the constant `COMPLETED` (owner decision 2026-10-27, option (c)).** A ledger row is inserted only in the transaction that settles the money (a digital top-up is credited in the same transaction that marks its `topups` row `SUCCESS`; pending and failed top-ups have no ledger row), so every `wallet_transactions` row is a completed movement, true by construction. Every serialized wallet transaction (`WalletTransaction`: `GET /wallets/me/transactions`, `GET /admin/customers/{customerId}/wallet/transactions` and `/{txnId}`, and the `POST /admin/wallets/{customerId}/cash-topup` response, all through the one serializer `toWalletTransactionResponse`) carries `status: "COMPLETED"`, the single enum value. It is set by the serializer: no column, no query and no join is added, nothing is stored, and a mutable status column on the append-only ledger stays forbidden. If a pending or failed feed is ever added it must come from a separate, non-ledger source, and the enum is widened by a new rule. Options considered and NOT chosen: (a) list `topups` rows in `PENDING` / `FAILED` beside the ledger as a separate, non-ledger feed; (b) a new migration adding an append-only `wallet_transaction_events` table (status changes as rows).

**Failure mode if unenforced.** Totals that drift from the ledger by float rounding, or a "used" figure that silently includes corrections.

**Test contract.** (`apps/api/src/modules/customers/customers.db.test.ts`, `customers.test.ts`)
- `BR-129a` Credits of every type sum into `totalCredited` and only ORDER_DEBIT and SUBSCRIPTION_DEBIT into `totalUsed`, exactly (500.00 + 0.10 + 0.20 + 10.00 + 1.00 = 511.30); the service renders paise as 2-decimal Money strings.
- `BR-129b` A wallet with no rows reports 0.00 for both; an out-of-scope customer is still 404.
- `BR-129c` Every serialized wallet transaction, credit or debit of any type, carries `status: "COMPLETED"`; the customer and admin response schemas require it and accept no other value; the admin list and detail read it through the real repo (`wallet.test.ts`, `customers.db.test.ts`).

---

### BR-130 — Stock adjustment and stock ledger rows name who created and who approved them, and one ledger row is readable alone inside the list's scope
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-27): owner request "Group D" D5 for the admin mobile stock screens; extends BR-37 (ledger-first, separate approval) and BR-30 (scope); `docs/rbac.json` `inventory.stock_adjustment.create` and `inventory.stock_ledger.view_own` (existing codes, unchanged) |
| **Status** | DERIVED (the names are read LIVE from `users.full_name`, not snapshotted: UNCONFIRMED) |
| **Layer** | Server-side: `stockAdjustmentsRepo` (`SELECT_ADJUSTMENT`), `inventoryRepo.listStockLedger` / `getStockLedgerEntryById` (LEFT JOINs in the same query); no schema change |
| **Scope** | Track 1 |

**Rule.** Every stock adjustment response (`GET /admin/stock-adjustments`, `GET /admin/stock-adjustments/{id}`, and the create, approve and reject responses, which share the shape) carries `createdByName` (the `users.full_name` of `createdBy`) and `approvedByName` (of `approvedBy`; `null` while the adjustment is not approved). Every stock ledger row (`GET /admin/stock-ledger`) carries `createdByName` (the `users.full_name` of the row's `created_by`, exposed as `performedBy`; `null` when the row has none) and `approvedByName`: a ledger row has no approver column, so it is derivable only for a row an approved adjustment inserted (`stock_adjustments.ledger_entry_id` = the row's id, BR-37b), where it is that adjustment's approver; for every other row it is `null`. Both are LEFT JOINs in the list or detail query itself (no per-row lookup) and are `null`, never an error, when a user row is missing. The names are read when the row is served, so a renamed user shows the new name on old rows. `GET /admin/stock-ledger/{id}` returns one row in exactly the list item's shape, with the list's permission and the list's `scopedWhere` warehouse filter: a row outside the caller's scope and an unknown id are the same 404 `NOT_FOUND` with the same body, never 403 (BR-30). Nothing here writes: no ledger row, adjustment, balance or audit row is created or changed. Scope filters of the existing lists are unchanged.

**Failure mode if unenforced.** The mobile screen resolves names one row at a time, or a detail read lets a Sub admin confirm that another warehouse's ledger row exists.

**Test contract.** (`apps/api/src/modules/stock-adjustments/stock-adjustments.names.test.ts`, `apps/api/src/modules/inventory/stock-ledger-detail.test.ts`)
- `BR-130a` An adjustment's list and detail rows name the creator; an approved one names the approver, a pending or rejected one has `approvedByName` null.
- `BR-130b` A ledger row names its recorder; the row an approved adjustment inserted names the adjustment's approver; any other row (and a row with no recorder) has `null` names.
- `BR-130c` `GET /admin/stock-ledger/{id}` returns the list item's exact shape for a row in scope; a row of another warehouse (Sub admin) and an unknown id are the same 404 with the same body.
- `BR-130d` Over HTTP the detail is 401 without a token, 403 for a farmer or customer (no grant), 422 for a malformed id and 404 for an unknown id; a Farmer Admin (`view`, no warehouse) gets the list's fail-closed result, so a 404.

---

### BR-131 — Warehouse capacity reports the near-full alert threshold, read from system_config by the alerts' own reader
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-27): owner request "Group D" D6(a) for the admin mobile capacity card; extends BR-66 (capacity is derived) and BR-77f (the `CAPACITY_NEAR_FULL` alert); `docs/rbac.json` `warehouse.own.view` / `warehouse.capacity.set` (existing codes, unchanged) |
| **Status** | DERIVED (the threshold value itself is the placeholder of open contradiction 25: UNCONFIRMED) |
| **Layer** | Server-side: `warehousesRepo.capacityThresholdPercent` delegating to `tasksAlertsRepo.getAlertThresholds`; `warehousesService.getCapacity` / `setCapacity`; no schema change |
| **Scope** | Track 1 |

**Rule.** `GET /warehouses/{id}/capacity` (and the `PATCH` response, which shares the shape) carries `thresholdPercent`: the value of `system_config.alert_capacity_utilization_percent`, read on every call through the very reader the alerts use (`tasksAlertsRepo.getAlertThresholds`), so the capacity card and the `CAPACITY_NEAR_FULL` alert can never disagree. A usable value is a JSON number from 0 to 100 and is returned as a JSON number; anything else (key missing, a string, null, below 0, above 100) is `null`, which is exactly when the alert is not raised (BR-77: "a missing or unusable threshold means that alert type is not raised"). No constant stands in for a missing value. It does not depend on `capacityKg` (present even while no capacity is set), it is a display value only (nothing is refused or clamped against it), and the endpoint's scope is unchanged (out of scope is still 404).

**Failure mode if unenforced.** A hard-coded 90 on the device drifts from the alert threshold the owner configures, or a missing key silently shows a made-up threshold while no alert is raised.

**Test contract.** (`apps/api/src/modules/warehouses/warehouse-capacity-threshold.test.ts`, `warehouses.test.ts`)
- `BR-131a` The service returns the repo's threshold with the capacity, for GET and for the PATCH response; out of scope is still 404 and reads no threshold.
- `BR-131b` Against PostgreSQL the value is the configured one (90 seeded; 95.5 after a change) and equals the alerts reader's; a missing or unusable value is `null`; a warehouse with no capacity still carries it.
- `BR-131c` Through the real router the capacity payload key set is the documented one, `thresholdPercent` included.

---

### BR-132 — The admin warehouse payload counts the live admin users bound to the warehouse
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-27): owner request "Group D" D6(b) for the admin mobile warehouse cards; extends BR-66 (warehouse read scope) and BR-25 (Sub admins are bound to one warehouse); `docs/rbac.json` `warehouse.all.view` / `warehouse.own.view` / `warehouse.profile.edit` (existing codes, unchanged) |
| **Status** | DERIVED (what counts as "staff" is UNCONFIRMED: implementer default awaiting the owner) |
| **Layer** | Server-side: `warehousesRepo.list` / `findById` (one grouped LEFT JOIN over `user_roles` and `users`); no schema change |
| **Scope** | Track 1 |

**Rule.** Every warehouse payload (`GET /warehouses`, `GET /warehouses/{id}`, and the `PATCH /warehouses/{id}` profile response, which reuses the detail read) carries `staffCount`, an integer: the number of DISTINCT users with a `user_roles` row whose `warehouse_id` is the warehouse (only `SUB_WH_ADMIN` and `MAIN_WH_ADMIN` rows can carry one, `user_roles_warehouse_only_for_wh_roles_chk`), live now (`valid_from <= now()` and `valid_to` null or later than now: the `LIVE_ROLE` reading of the admin-account modules, which end a role by setting `valid_to = now()`), whose user is `ACTIVE` and not soft-deleted. A user bound twice to the same warehouse counts once; a warehouse with nobody is 0. It is computed by one grouped aggregate joined into the list or detail query, never a per-row lookup, and never changes which warehouses a caller sees. Non-login warehouse staff (`warehouse_staff`, Module 14) are not counted; counting them instead, or as well, is the open alternative. Every warehouse route is admin-only (`FARMER` and `CUSTOMER` hold `none` on all three codes), so no customer-facing response gains the field.

**Failure mode if unenforced.** The card counts disabled or ended admins, double-counts a user holding two bindings, or issues one query per warehouse.

**Test contract.** (`apps/api/src/modules/warehouses/warehouse-staff-count.test.ts`)
- `BR-132a` Distinct ACTIVE, undeleted users with a live binding are counted (a binding ending in the future is live); ended, future-dated, disabled, pending, deleted and other-warehouse bindings are not; the list and the detail agree and the list repeats no warehouse.
- `BR-132b` Through the real router the detail and list carry the live count and the documented key set; a customer is still 403 on both.

---

### BR-133 — The daily cash summary also totals the day's cash figures across every warehouse the caller may see
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-27): owner request "Group D" D6(c) for the admin mobile Daily Cash Summary; extends BR-74 (the figures and their day) and BR-30 (scope); `docs/rbac.json` `finance.cash_close.manage` (existing code, unchanged) |
| **Status** | DERIVED (the field name `totalAcrossWarehouses` and the active-only reading are UNCONFIRMED) |
| **Layer** | Server-side: `cashCloseRepo.dayFiguresTotal` (one query, `warehouseScopeFilter`), `cashCloseService.dailySummary`; no schema change |
| **Scope** | Track 1 |

**Rule.** `GET /admin/finance/daily-summary` keeps its per-warehouse figures unchanged and also carries `totalAcrossWarehouses`: `warehouseCount` and the five BR-74 figures (`openingCash`, `cashSales`, `cashTopUps`, `cashExpenses`, `expectedClosing`) for the same Asia/Kolkata day, summed over every warehouse the caller may see that is active and not deleted (the warehouses a summary may be asked for at all: an inactive one is 422 there). The scope is `warehouseScopeFilter`: a caller not confined to a warehouse (Super Admin, TOHFA Admin, Main) totals every active warehouse; a Sub Warehouse Admin only its own, so its total equals its own figures. The definitions are BR-74's, warehouse by warehouse (cash sales, cash top-ups and cash expenses of the day; opening cash = the counted cash of that warehouse's latest earlier close, 0 with none), so the total always equals the sum of the per-warehouse summaries of those warehouses. Each row is converted to integer paise in SQL (`amount * 100`, exact for `numeric(12,2)`) before it is summed, and `expectedClosing` is computed in integer paise; no float is involved. The total does not depend on which `warehouseId` is named and does not relax the existing requirement to name one. Nothing is written.

**Failure mode if unenforced.** The owner adds four screens by hand (with float drift), or a Sub admin's total leaks another warehouse's cash.

**Test contract.** (`apps/api/src/modules/finance/cash-close.total.test.ts`)
- `BR-133a` An all-scope caller's total is the exact sum over every active warehouse (an inactive warehouse is left out), equal to the sum of each warehouse's own summary and the same whichever warehouse is named; the per-warehouse figures are unchanged.
- `BR-133b` A Sub admin's total covers only its own warehouse and equals its own figures.
- `BR-133c` A day with no cash anywhere totals 0.00 for every figure.

---

### BR-134 — A system message carries its announcement type, GENERAL unless one was set
| | |
|---|---|
| **Source** | Derived rule (added 2026-10-27): owner request "Group D" D6(d) for the admin mobile system-message cards, owner decision 2026-10-27 to add a `type` column; extends BR-65 (visibility unchanged); `docs/rbac.json` `notification.own.view` / `notification.own.mark_read` (existing interim codes, unchanged) |
| **Status** | DERIVED (the value set `GENERAL`, `MAINTENANCE`, `ALERT`, `PROMOTION` is UNCONFIRMED: implementer proposal, the owner has not defined the kinds) |
| **Layer** | Database: `announcements.type` (`db/migrations/0081_announcement_type.sql`), `NOT NULL DEFAULT 'GENERAL'` with `announcements_type_chk`; server-side: `systemMessagesRepo` (selected with the other columns), `systemMessagesService` mapping |
| **Scope** | Track 1 |

**Rule.** Every announcement has a `type`, one of `GENERAL`, `MAINTENANCE`, `ALERT`, `PROMOTION`, enforced by a CHECK constraint; any other value is rejected by the database. The column defaults to `GENERAL`, so every announcement that existed before migration 0081 reads as `GENERAL`, and every existing insert path that does not name a type keeps working unchanged. The system-message reads (`GET /system-messages`, `GET /system-messages/{id}`, and the `POST /system-messages/{id}/read` response, which reuses the same item) carry `type`, always present. It is informational only: it changes no visibility (BR-65 is unchanged), and there is no `type` filter on the reader-facing list (an unknown query parameter is still 422). Announcements are created and edited only through the admin endpoints added by BR-213 on 2026-11-23, which set `type` from the same value set; until then no endpoint wrote one.

**Failure mode if unenforced.** The admin app guesses a kind from the title, or a free-text kind lets an unknown value reach a client switch with no case for it.

**Test contract.** (`apps/api/src/modules/system-messages/system-messages.test.ts`)
- `BR-134a` The service maps the row's type onto the item; the response schema requires `type` and rejects a value outside the set.
- `BR-134b` Against the real database: an announcement inserted without a type reads as `GENERAL` on list and detail, one inserted as `MAINTENANCE` reads as `MAINTENANCE`, and a type outside the set is rejected by the CHECK constraint.

---

### BR-135 — One role per account; only FARMER, FARMER_ADMIN and CUSTOMER may be combined
| | |
|---|---|
| **Source** | Owner rule (2026-11-03, final; supersedes the looser wording of 2026-11-02): a user holds exactly one role; FARMER + FARMER_ADMIN (a Farmer Admin is an elected farmer), FARMER + CUSTOMER and FARMER_ADMIN + CUSTOMER may be held together; nothing else may be combined. Declared in `docs/rbac.json` `allowedRoleCombinations` |
| **Status** | CONFIRMED |
| **Layer** | Server-side: `apps/api/src/rbac/loadRbac.ts` (`allowedRoleCombinations`, `isAllowedRoleSet`) and `apps/api/src/rbac/roleExclusivity.ts` (`assertMayGrantRole`), called by `adminPromotionsService.create` / `approve` and `farmerApplicationsService.approveApplication`. Database: migration `0083_role_exclusivity_strict.sql` (trigger functions of `0082_role_exclusivity.sql` on `user_roles` and `farmers`). Seed: `db/seed/003_dev_users.sql` |
| **Scope** | Track 1 |

**Rule.** An account holds exactly one role, with one exception: FARMER, FARMER_ADMIN and CUSTOMER form one group, and any combination of them may be held together (FARMER + FARMER_ADMIN, FARMER + CUSTOMER, FARMER_ADMIN + CUSTOMER, and all three). The group follows from the owner's three allowed pairs: every pair inside it is allowed, so the three together are too. `docs/rbac.json` declares it as `allowedRoleCombinations: [["FARMER", "FARMER_ADMIN", "CUSTOMER"]]`, meaning any subset of a listed group may be held together and a role in no group is held alone. SUPER_ADMIN, TOHFA_ADMIN, MAIN_WH_ADMIN and SUB_WH_ADMIN are therefore never combined with any other role, including FARMER_ADMIN and each other (TOHFA_ADMIN + FARMER_ADMIN is refused). A live `farmers` row (one whose `deleted_at` is null) counts as holding FARMER; an ended role assignment (`valid_to` in the past) and a soft-deleted farmers row count as not held. A change that would leave an account with a role set outside this rule is refused with 409 `CONFLICT` (`meta.rule = "BR-135"`) and nothing is written:
- a promotion request (create or approve): the set is judged AFTER the request's `fromRole` ends, so FARMER_ADMIN -> TOHFA_ADMIN is allowed only when the account keeps no other role and no live farmers row;
- approving a farmer application whose account (the application's user, or the live user holding its mobile) holds SUPER_ADMIN, TOHFA_ADMIN, MAIN_WH_ADMIN or SUB_WH_ADMIN (a customer or Farmer Admin applicant is approved as usual).
Every other place that adds a role creates a brand-new account in the same transaction and refuses a mobile that is already registered (admin account create, Sub Warehouse Admin create, customer sign-up, OAuth sign-up through OTP verify), or adds another assignment of a role the account already holds (Farmer Admin zones), so it cannot produce a forbidden set; the database triggers cover them anyway. The database refuses a forbidden set on every new `user_roles` row and on every new or restored `farmers` row (check violation, `BR-135` in the message). Rows that existed before migration 0083 are not touched or checked, and re-inserting a role the account already holds (a seed re-run with `ON CONFLICT DO NOTHING`, another Farmer Admin zone) is not checked either.

**Failure mode if unenforced.** `resolveScope` merges every role an account holds, and the access token's `farmerId` comes from the farmers row; a scope that carries a farmerId is never confined to a warehouse (`isWarehouseConfinable` fails closed). The dev seed gave the Sub Warehouse Admin a FARMER role and a farmers row "for mobile access", and its tasks, alerts, sales summary and warehouse activity all answered 404 "Warehouse not found" for its own warehouse. A staff admin holding a second role would likewise carry that role's scope into every request.

**Test contract.**
- `BR-135` (`apps/api/src/rbac/roleExclusivity.test.ts`) `allowedRoleCombinations` is the one group FARMER + FARMER_ADMIN + CUSTOMER and names real roles; `isAllowedRoleSet` allows no role, every single role and every subset of the group in any order, and refuses each of the four staff admins combined with any other role; `assertMayGrantRole` refuses TOHFA_ADMIN + FARMER_ADMIN in both orders and every admin + other-role pair in both orders, refuses an admin for an account with a live farmers row, allows every subset of the group in every grant order, and judges a promotion after its ending role is removed.
- `BR-135` (`apps/api/src/modules/admin-promotions/admin-promotions.role-exclusivity.test.ts`) Create and approve refuse a target that would keep FARMER, CUSTOMER, a live farmers row or another admin role after `fromRole` ends (409, nothing written), and still promote a target that keeps nothing.
- `BR-135` (`apps/api/src/modules/farmer-applications/farmer-applications.role-exclusivity.test.ts`) Approval refuses an applicant account holding any of the four staff admin roles (also when found by mobile, also beside a group role) before anything is written, and approves a Farmer Admin, customer, or Farmer Admin + customer applicant.
- `BR-135` (`apps/api/src/rbac/roleExclusivity.db.test.ts`, PostgreSQL) The triggers refuse each forbidden combination on insert and on restoring a soft-deleted farmers row, allow every subset of the group in several orders, ignore ended roles and soft-deleted farmers rows, do not re-check a repeated insert of a role already held, and the SQL group list (`app_br135_allowed_groups()`) matches `docs/rbac.json`.
- `BR-135` (mobile: `apps/mobile/src/shell/auth/entryRole.test.ts`, `apps/mobile/src/roles/farmer/tests/login_entry_role.test.tsx`, `apps/mobile/src/roles/customer/tests/customer_foundation.test.ts`, `customer_otp_screen.test.tsx`) An account holding FARMER + CUSTOMER opens the side of the entry the person signed in through, whatever order the server lists its roles in: the farmer/staff Login completes a role selection with an admin role, else FARMER (never CUSTOMER), and its password, Google/Facebook and OTP paths route on FARMER; the customer OTP sign-in opens the customer side. An entry whose role the account does not hold is refused with a translated message (the farmer Login also ends the session it just received), never opened as the other role. The entry is remembered so the Splash restore and Create Password reopen the same side, and forgotten on sign-out. The client only selects among the roles the server returned; it never grants one.

---

### BR-136 — The community planting summary is a k-anonymous aggregate with no farmer identity
| | |
|---|---|
| **Source** | Derived rule (added 2026-11-03): mobile `TohfaCalendarScreen.tsx` ("TOHFA Calendar — What the community is growing", hard-coded until now); `docs/crop-planning-insight-design.md` spec gap 1; extends BR-16 (allow-list serializer, no farm identity) and is bounded by BR-36 (open contradiction 34, resolved 2026-12-02); `docs/rbac.json` `farmer.community.view_planting_summary` (FARMER `all`); `system_config.community_planting_min_farmers` = 5 (migration 0213) |
| **Status** | DERIVED (CONFIRMED 2026-12-02: FARMER granted `all`; k = 5; open contradiction 34 resolved) |
| **Layer** | Server-side: `apps/api/src/modules/community-planting/` (`communityPlantingRepo`, `communityPlantingService`); no schema change |
| **Scope** | Track 1 |

**Rule.** `GET /farmers/community/planting-summary?crop=&month=&region=` returns, across ALL farmers, how many distinct farmers grow each crop and the summed quantity, and `GET /farmers/community/planting-filters` returns its filter options.
1. **What counts.** A `farm_crops` row with status `PLANNED` or `GROWING`, not soft-deleted, on a plot and farm that are not soft-deleted, of a farmer who is not soft-deleted and whose `application_status` is `APPROVED`, for a crop that is not soft-deleted. Quantity is `expected_yield_kg` summed in integer grams (a planting with no expected yield counts as a farmer and adds 0 kg). `month` (1-12) matches the calendar month of `planted_on` in any year; a planting with no `planted_on` never matches a month (decision 2 below). `region` is the farm's `taluk`, or the farmer's profile `farmers.taluk` when the farm's is NULL or blank (decision 1 below), trimmed and case-folded (`initcap(lower(btrim(COALESCE(NULLIF(btrim(farms.taluk), ''), farmers.taluk))))`) on both sides, the same expression in the summary, the region gate and the filter options (`BR-136j`); `crop` is a `crop_master` id. Filters combine with AND (`BR-136e`).
2. **k-anonymity.** k = `system_config.community_planting_min_farmers`, read on every call; it must be a JSON integer >= 2, otherwise both endpoints answer 503 `COMMUNITY_PLANTING_NOT_CONFIGURED` before any planting is read. Migration 0213 ships k = 5 (decided 2026-12-02) (`BR-136c`). A crop with fewer than k distinct farmers is not listed (`BR-136a`). Crops below k are folded into `other` (`{farmers, quantityKg}`: no crop named, and no count of the folded crops), returned only when they together have >= k distinct farmers and pass rule 8, else `null`.
3. **Totals over released data only.** `totals.farmers` is the distinct farmers across the released groups (`byCrop` plus `other` when released), `totals.totalPlantedKg` their summed quantity, `totals.crops` the number of named `byCrop` rows only (the folded crops are not counted, `BR-136i`); a suppressed crop never contributes, so it cannot be recovered as "total minus rows" (`BR-136b`). `totals.farmers` is `null` (withheld) when the total minus any one released group would be 1..k-1 farmers (`BR-136i`). A slice with no data and a slice whose every group is below k both read as the same empty summary.
4. **No identity.** No response carries a farmer id, farmer name, farm name, plot, village, coordinate or any other identifier: the repo returns a per-query rank instead of the farmer id, and every response object is built field by field and parsed through an allow-list Zod schema that strips unknown keys (`BR-136d`).
5. **Filter options.** Active undeleted crops, the months 1-12 as integers (labels come from the client's i18n catalogue), and only the regions that on their own reach k distinct farmers with an active planting; no region count is sent (`BR-136f`).
6. **Who.** `farmer.community.view_planting_summary`, granted to FARMER `all` (decided 2026-12-02). Other roles are 403. Read-only; nothing is written, nothing is audited (`BR-136g`).
7. **Region gate.** A `region` filter is accepted only when that region on its own reaches k distinct farmers with an active planting, counted exactly as rule 5 counts it. A region below k, or one that does not exist, returns the identical empty summary (filters echoed, zero totals, no rows, `other` null) and no planting is read, so the answer cannot tell a small region from a nonexistent one (`BR-136h`). An under-k region could not release a group anyway (every group in it is below k); the gate makes that a guarantee rather than a consequence, and keeps the summary and the filter options in agreement.
8. **Slice differencing.** In a slice filtered by `month` and/or `region`, a group (a `byCrop` crop, or the folded `other` crops together) is withheld entirely (not listed, not folded into `other`, not in the totals) when, for any coarser slice the caller could also request (month dropped, region dropped, or both), the farmers with a planting of those crops in the coarser slice but outside the requested one number 1..k-1. Otherwise "crop everywhere minus crop here" would isolate that small group's farmers and kilograms. The `crop` filter needs no such check: a crop-filtered slice returns the same row as the unfiltered one (`BR-136i`).

**Decisions (product owner said "proceed", 2026-11-05, with no further detail; each is the safest default, chosen by the implementer — default chosen, owner may revise).**
- **Decision 1 — region source.** Farms created by the application-approval path (`farmer-applications.service.ts`, the `INSERT INTO farms` on approval) carry only village/district, so `farms.taluk` is NULL for those farmers, while the same approval fills `farmers.taluk` (column from `0003_farmers_and_farms.sql`). The region is therefore `COALESCE(NULLIF(btrim(farms.taluk), ''), farmers.taluk)`: the farm's own taluk wins when present, the profile taluk fills the gap. No data is backfilled and the approval insert is unchanged (a read-time fallback needs no migration and is reversible). Default chosen, owner may revise.
- **Decision 2 — month of a PLANNED planting.** `farm_crops` has no planned/expected sowing date (only `planted_on`, `expected_harvest_on`, `actual_harvest_on`); `farm_crop_milestones.target_date` is derived from `planted_on` and is NULL whenever it is. So a planting with no `planted_on` still counts in the unfiltered summary but matches no month (`BR-136k`); behaviour unchanged. Inferring a sowing month from `expected_harvest_on` minus a crop duration was rejected as a guess. Adding a planned-sowing column is a schema change for the owner to request. Default chosen, owner may revise.
- **Decision 3 — privacy.** Rules 7 and 8, `other` without a crop count, `totals.crops` counting named rows only, and `totals.farmers` withheld when one subtraction would isolate a group below k. Default chosen, owner may revise.

**Not built.** The screen's "Customer wishlist demand" list: no wishlist table or module exists, so no endpoint is offered for it rather than fabricating demand from another source; the mobile section, whose static rows were invented placeholder figures, is hidden (`SHOW_STATIC_WISHLIST_DEMAND = false`) until a data source exists. Residual risk to put to the owner: rule 8 closes single-step differencing of one group against the same group in a coarser slice, and rule 3 closes "farmer total minus one group"; multi-step attacks across responses whose released crop sets differ (for example combining `other` from two slices, or inclusion-exclusion over several totals) are not provably closed, and the region gate and both checks only count farmers, so they assume farmers are the unit to protect. Closing them fully would need noise or fixed, coarser slices.

**Failure mode if unenforced.** A crop grown by one farmer in one taluk publishes that farmer's planting and expected yield to every other farmer; or the threshold silently falls back to a literal and groups of one ship.

**Test contract.** (`apps/api/src/modules/community-planting/community-planting.test.ts`)
- `BR-136a` A crop below k is not listed; a crop at exactly k is; small crops fold into `other` only when together they reach k.
- `BR-136b` Totals cover released groups only (a suppressed crop's quantity appears nowhere); a farmer in several released crops is counted once.
- `BR-136c` k comes from `system_config`; changing it changes what is released; a missing or unusable value (absent, null, 0, 1, 2.5, a string, a boolean, an object) is 503 `COMMUNITY_PLANTING_NOT_CONFIGURED` and no planting data is read; against PostgreSQL no migration or seed ships the key, so both endpoints fail closed.
- `BR-136d` With identifiers injected into repo rows, the response key sets are exactly the documented ones and the serialized response contains none of them.
- `BR-136e` The crop, month and region filters reach the repo and are echoed; against PostgreSQL harvested, failed, soft-deleted and unapproved-farmer plantings are excluded, month is the month of `planted_on`, and the region matches trimmed and case-insensitively.
- `BR-136f` Filter options list the 12 months, the active crops, and only regions at or above k.
- `BR-136g` Both routes are 401 without a token and 403 for every role (the permission exists in `docs/rbac.json` and is granted to none); the query schemas reject a bad month, a non-UUID crop, an empty region or an unknown parameter.
- `BR-136h` A region below k and a region that does not exist return identical summaries (apart from `generatedAt`) and no planting is read; a region at exactly k is queried; no region filter skips the gate; against PostgreSQL an under-k region answers like the same name with no farms.
- `BR-136i` `other` has no `crops` key and `totals.crops` equals `byCrop.length`; a crop (or the folded `other` group) is withheld from a month/region slice when the outside-the-slice farmers of any coarser slice number 1..k-1 (including a farmer with plantings both inside and outside), and released when that set is empty or >= k; `totals.farmers` is null when the total minus one released group is 1..k-1; against PostgreSQL a crop grown by one farmer in another taluk, or by one farmer in another month, is withheld from the region or month slice.
- `BR-136j` (PostgreSQL) A farm with a NULL or blank taluk falls back to `farmers.taluk` in both the summary and the filter options; a farm taluk, when present, wins over the profile taluk.
- `BR-136k` (PostgreSQL) A PLANNED planting with no `planted_on` counts in the unfiltered summary and matches none of the 12 months.

**See also BR-290 (2026-12-10).** The TOHFA Calendar crop detail shows a crop's community figure only as this endpoint releases it (its own `byCrop` row); it never derives a withheld figure, and k is unchanged.

### BR-142 — Produce Control Calendar read-only views, scope, allow-list, and recorded-events tracking
| | |
|---|---|
| **Source** | Derived rule (added 2026-11-10): mobile `TohfaAdminDashboardScreen.tsx` (T:1143-2778) and `FarmerAdminDashboardScreen.tsx` (FA:2061-2160) Produce Control Calendar screens; `docs/rbac.json` `produce.calendar.view_consolidated`; aligns with BR-108a (farmer directory scope) and BR-57 (milestone tracking) |
| **Status** | DERIVED (owner-approved scope pattern P1 / BR-108a; see open contradiction 36) |
| **Layer** | Server-side: `apps/api/src/modules/admin-produce/` (`adminProduceRepo`, `adminProduceService`, `adminProduceRoutes`); no schema change |
| **Scope** | Track 1 |


**Extended 2026-12-07 by BR-255.** The calendar day events gain an `ACTIVITY` type (one per farm diary entry, with its category and sub-activity), every event item gains `activity` (null for the other types), and each month day gains an `activity` count. The day-events order gains a tie-breaker id. Records, totals and detail are unchanged.
**Rule.** `GET /v1/admin/produce/records`, `GET /v1/admin/produce/records/{id}`, `GET /v1/admin/produce/calendar`, `GET /v1/admin/produce/calendar/events`, and `GET /v1/admin/produce/filter-options` provide scoped, read-only produce and crop planting data for the admin Produce Control Calendar.
1. **Permission and grants.** Gated by `produce.calendar.view_consolidated`: SUPER_ADMIN `all`, TOHFA_ADMIN `all`, FARMER_ADMIN `view`, MAIN_WH_ADMIN `view`, SUB_WH_ADMIN `view`. FARMER and CUSTOMER roles have no grant (403). Unauthenticated requests are 401.
2. **Scope (BR-108a pattern).** A crop record is visible to the caller exactly when its farmer is visible to the caller in `GET /admin/farmers`:
   - SUPER_ADMIN, TOHFA_ADMIN, and MAIN_WH_ADMIN see all active, undeleted records.
   - FARMER_ADMIN sees only records belonging to farmers whose current `farmers.zone_id` matches one of the caller's assigned zones (`scope.zoneIds`).
   - SUB_WH_ADMIN sees only records belonging to farmers whose current `farmers.zone_id` belongs to zones associated with the caller's warehouse (`zones.warehouse_id = scope.warehouseId`).
   - Reuses `farmerScopeFilter` (shared with `admin-farmers`) so scoping logic is identical across admin modules.
3. **Row visibility.** A crop record is visible only when `farm_crops`, its `plots`, its `farms`, and the associated `farmers` all have `deleted_at IS NULL`, and the farmer is within the caller's scope.
4. **Absent, not forbidden.** An `id` outside the caller's scope, soft-deleted, or nonexistent returns 404 `NOT_FOUND` on detail reads (`GET /admin/produce/records/{id}`). In list queries, filter parameters (`farmerId`, `zoneId`) specifying an entity outside the caller's scope return an empty result (`items: []`, `total: 0`), never 403.
5. **Read-only and no auto-initialisation.** All endpoints are strictly read-only. No row is written to `farm_crop_milestones`, `audit_log`, or any other table. In particular, `GET /admin/produce/records/{id}` does not auto-initialize milestone templates (unlike farmer-facing crop detail, BR-57 rule 2); if no milestone rows exist, it returns `stages: []`.
6. **Field allow-list.** Response objects are explicitly mapped and parsed through strict Zod schemas. Sensitive farmer PII (mobile, email, Aadhaar, address), GPS coordinates (centroid_lat/lng, farm boundary, plot boundary), storage keys, and diary photos are never returned.
7. **Recorded events only.** Calendar month markers (`GET /admin/produce/calendar`) and calendar day events (`GET /admin/produce/calendar/events`) count and list only recorded historical events:
   - `planting`: `farm_crops.planted_on = date`
   - `growthStage`: `farm_crop_milestones.status = 'COMPLETED' AND completed_on = date` (only COMPLETED milestones count towards progress, BR-57 rule 3; PENDING and SKIPPED milestones are never counted even if they carry a date)
   - `harvest`: `farm_crops.actual_harvest_on = date`
   - `expected_harvest_on` is a forecast and is NEVER counted as a harvest or shown as an event marker (binding design footnote T:1391).
8. **Filter options.** `GET /admin/produce/filter-options` returns active, undeleted `zones` within the caller's visibility scope (all for SA/TA/Main; assigned zones for Farmer Admin; warehouse zones for Sub WH Admin) and active, undeleted `crop_master` rows.

**Failure mode if unenforced.** A Farmer Admin could inspect crop plantings and harvest schedules of farmers outside their assigned zones; forecasts could be presented as confirmed harvests; or sensitive farmer PII and GPS boundary data could leak through admin produce endpoints.

**Test contract.** (`apps/api/src/modules/admin-produce/admin-produce.test.ts`)
- `BR-142a` Farmer Admin sees only records of farmers in its assigned zones in records list, calendar month summary, day events, and filter-options; another zone's record id in detail read returns 404; filtering by another zone or out-of-scope farmerId returns empty list / zero total, not 403.
- `BR-142b` Sub WH Admin sees only records in its warehouse's zones; Super Admin, Tohfa Admin, and Main WH Admin see all; FARMER and CUSTOMER roles receive 403; unauthenticated requests receive 401.
- `BR-142c` `page.total` (when `includeTotal=true`) equals the exact count of records visible to the caller's scope and filters; out-of-scope records are never counted.
- `BR-142d` Soft-deleted `farm_crops`, `plots`, `farms`, `farmers`, and milestone rows are excluded from all lists, calendar markers, day events, and detail lookups.
- `BR-142e` Detail read on a record without milestones returns `stages: []` and writes 0 rows to `farm_crop_milestones` and `audit_log`.
- `BR-142f` Calendar month grid and day events count only recorded events (planting via `planted_on`, completed milestone via `completed_on`, harvest via `actual_harvest_on`); expected harvests produce no marker and no event; PENDING or SKIPPED milestones are excluded.
- `BR-142g` Allow-list enforcement: injected extra fields (mobile, email, centroid, boundaries) do not appear in serialized responses and key sets match documented specification.
- `BR-142h` Input validation: invalid month format, invalid date format, invalid UUIDs, invalid statuses, limit < 1 or > 100, and unknown query parameters return 422 `VALIDATION_FAILED`.

---

### BR-137 — Animal records are owner-scoped and farm-side only
| | |
|---|---|
| **Source** | `apps/mobile/src/roles/farmer/screens/farm/livestock/AnimalDetailScreen.tsx` (farmer app, added 2026-11-03); `db/migrations/0024_livestock.sql` (`withdrawal_until` comment); `db/migrations/0084_livestock_animal_records.sql` (composite foreign key `(animal_id, farm_id)` onto `livestock_animals (id, farm_id)` and an index on `farm_id` per table); extends BR-36 (own-data ownership) and BR-16 (no farm identity toward customers) |
| **Status** | DERIVED (product decision pending) |
| **Layer** | Server-side: `apps/api/src/modules/livestock/` (`livestock.service.ts` ownership check through `scope.farmerId`; `livestock.repo.ts` joins `livestock_animals` to `farms` filtered by `farmer_id`); tables `livestock_health_records`, `livestock_breeding_records`, `livestock_feed_plans`, `livestock_feed_logs`, `livestock_housing_records`, `livestock_hygiene_logs` |
| **Scope** | Track 1 |

**Rule.** The six per-animal record resources under `/farmers/me/livestock/animals/{animalId}/` (`health-records`, `breeding-records`, `feed-plans`, `feed-logs`, `housing-records`, `hygiene-logs`; GET lists, POST creates) belong to the animal's owner only. GET needs `farmer.livestock.view_own`, POST needs `farmer.livestock.create_own`; no new permission code exists.
1. **Ownership.** The animal must belong to one of the caller's farms (`livestock_animals.farm_id` to `farms.farmer_id`) and neither animal nor farm may be soft-deleted. A POST on a foreign, nonexistent or soft-deleted animal is 404 and writes nothing. A GET list on such an animal is 200 with an empty page, never 403 or 404, so the response does not reveal whether the row exists.
2. **Any lifecycle status.** Records may be added to an animal that has left the herd (back-filling history after a sale is legitimate).
3. **Attachments.** `attachmentUploadId` (health, breeding, feed plan, housing) must reference a live (not soft-deleted) upload owned by the caller, signed with purpose `FARMER_DOCUMENT`, else 422 `VALIDATION_FAILED`. The `uploads` table has no purpose column: the purpose is the first segment of `storage_key` (`<purpose lower-cased>/...`, written and read only through `uploads.schema.ts` `storageKeyPrefixFor` / `uploadPurposeOfStorageKey`); an unrecognised prefix is treated as a wrong purpose. **Default chosen, owner may revise** (2026-11-05, owner said "proceed" with no detail): (a) only `FARMER_DOCUMENT` is accepted because it is what the farmer app signs and it is non-public; public purposes (`LISTING_PHOTO`, `PROFILE_PHOTO`, `POD_PHOTO`) and other features' purposes are refused. A dedicated `LIVESTOCK_DOCUMENT` purpose would be cleaner but is a spec addition the owner has not asked for. (b) **Upload status is not checked because none exists**: `uploads` records no completed / scanned / rejected state (only `deleted_at`, which is checked), so "the file was actually uploaded and passed review" cannot be verified server-side today. That is an open gap shared by every `*UploadId` field, not specific to livestock.
4. **Farm-side only (BR-16).** Responses are parsed through allow-list Zod schemas: `farm_id` is stored on every row but never returned, and no record ever reaches a customer response.
5. **Lists.** Soft-deleted rows are excluded; ordering is newest first by the resource's date column, then `created_at`, then `id`; cursor-paginated with `limit` 1-100 (default 20); a malformed cursor is 422.
6. **BR-38 note.** Everything recorded is farmer-entered. `nextDueDate`, `followUpDate`, `nextCheckDate` and `expectedDeliveryDate` are stored values only: nothing schedules a reminder, raises a notification or generates advice from them.

**Failure mode if unenforced.** One farmer reads or back-fills another farmer's animal health, breeding or feed history (or probes which animal ids exist), or farm-identifying data from these tables leaks into a customer-facing response.

**Test contract.** (`apps/api/src/modules/livestock/livestock.test.ts`)
- `BR-137a` A POST on another farmer's animal is 404 and nothing is written.
- `BR-137b` A GET list on another farmer's animal is 200 with `{items: [], page: {nextCursor: null, hasMore: false}}`.
- `BR-137c` An `attachmentUploadId` that is missing or not owned by the caller is 422.
- `BR-137d` Soft-deleted rows are excluded from every list.
- `BR-137e` Every route is 401 without a token and 403 for CUSTOMER, MAIN_WH_ADMIN and SUB_WH_ADMIN; POST is also 403 for FARMER_ADMIN (`create_own` is `none` for FARMER_ADMIN).
- `BR-137f` Responses are allow-listed: no `farmId` or `farm_id` key appears in any response, even when the repo row carries one.
- `BR-137g` Cursor pagination is stable across pages and an invalid cursor is 422.
- `BR-137h` Against PostgreSQL a record row whose `farm_id` differs from its animal's farm is refused by the composite foreign key `(animal_id, farm_id)`; the stored copy can never disagree with the animal.
- `BR-137i` The caller's own upload signed for any purpose other than `FARMER_DOCUMENT` (e.g. `LISTING_PHOTO`, `PROFILE_PHOTO`, `PEST_PHOTO`, `SOIL_TEST_REPORT`, `WORKER_ID_PROOF`) or with an unrecognised key prefix is 422 and nothing is written; against PostgreSQL a soft-deleted own upload is also 422 and a `farmer_document/` upload is accepted.

---

### BR-138 — A treatment's withdrawal window extends the animal's withdrawal date, never shortens it
| | |
|---|---|
| **Source** | `apps/mobile/src/roles/farmer/screens/farm/livestock/AnimalDetailScreen.tsx` (farmer app, added 2026-11-03); `db/migrations/0024_livestock.sql` (`withdrawal_until` comment); `db/migrations/0084_livestock_animal_records.sql` |
| **Status** | DERIVED (product decision pending) |
| **Layer** | Server-side: `livestock.service.ts` creates the health record and updates `livestock_animals.withdrawal_until` in one transaction; Zod date refinements in `livestock.schema.ts` |
| **Scope** | Track 1 |

**Rule.** `POST /farmers/me/livestock/animals/{animalId}/health-records` with `recordType: TREATMENT` and `milkWithdrawal` and/or `meatWithdrawal` sets `livestock_animals.withdrawal_until = GREATEST(COALESCE(withdrawal_until, newEnd), newEnd)`, where `newEnd` is the latest supplied `endDate`, in the same transaction as the insert (and bumps `updated_at`). An existing later date is never shortened. A record with no withdrawal leaves the animal untouched. Within a treatment, `endDate` must be on or after its `startDate` and on or after `recordDate`, and `medicationEndDate` on or after `medicationStartDate`. Withdrawal fields exist only on `TREATMENT`; the other variants are strict and reject them.

**Failure mode if unenforced.** A medicated animal's withdrawal window is lost or shortened, so produce from it is treated as organic-sellable while still inside the withdrawal period (see BR-139), or a half-applied write records the treatment without the withdrawal.

**Test contract.** (`apps/api/src/modules/livestock/livestock.test.ts`)
- `BR-138a` A treatment whose `milkWithdrawal.endDate` is later than the animal's current `withdrawalUntil` (or the animal has none) sets `withdrawalUntil` to that date.
- `BR-138b` A treatment with an earlier `endDate` leaves `withdrawalUntil` unchanged.
- `BR-138c` An `endDate` before its `startDate` or before `recordDate` is 422 and nothing is written.
- `BR-138d` Withdrawal fields on a non-`TREATMENT` variant are rejected (422, strict schema).
- `BR-138e` The record insert and the animal update roll back together when either fails.

---

### BR-139 — Produce from an animal under withdrawal is stored restricted from sale
| | |
|---|---|
| **Source** | `apps/mobile/src/roles/farmer/screens/farm/livestock/AnimalDetailScreen.tsx` (farmer app, added 2026-11-03); `db/migrations/0024_livestock.sql` (`withdrawal_until` comment); `db/migrations/0084_livestock_animal_records.sql`; extends BR-138 |
| **Status** | DERIVED (product decision pending) |
| **Layer** | Server-side: `livestock.service.ts` `createProductionLog`; `livestock_production_logs.restricted_from_sale` |
| **Scope** | Track 1 |

**Rule.** `POST /farmers/me/livestock/production-logs` naming an `animalId` whose `withdrawal_until` is on or after `loggedOn` (default today) stores `restricted_from_sale = true`, whatever `restrictedFromSale` the client sent; a client `false` cannot override it. With no `animalId`, or with no / an expired withdrawal (`withdrawal_until` before `loggedOn`), the client's value is stored (default `false`). `fatPercent` is only accepted when `productType` is `MILK` (422 otherwise). The flag is a stored fact on the log; nothing is scheduled or notified from it (BR-38). Farm-side only: it never appears in a customer response (BR-16).

**One date for every product (default chosen, owner may revise; open question).** A health record stores `milk_withdrawal_until` and `meat_withdrawal_until` separately, but BR-138 folds both into the single animal-level `withdrawal_until` (the later end date), and this rule compares every `productType` against that one date. So a meat-only withdrawal also restricts milk, eggs, wool and manure until it ends. This is the stricter reading and is kept deliberately (2026-11-05, owner said "proceed" with no detail): the rule text names one date, eggs/wool/manure have no withdrawal window of their own in the schema, and a product-specific comparison would make produce sellable earlier, which only the owner can approve. **Open question for the owner:** should `MILK`/dairy compare against the latest `milk_withdrawal_until` and `MEAT` against `meat_withdrawal_until` (and what governs eggs, wool and manure)? Until answered, `BR-139e` pins the stricter behaviour.

**Sale paths (BR-139f).** `restricted_from_sale` is a stored fact; nothing turns livestock produce into a listing, inventory intake or goods receipt yet (listings are keyed to `crop_master`; nothing outside the livestock module reads `livestock_production_logs`). So there is no sale path to enforce it on today. `livestock.service.ts` exports `assertProductionLogsSellable` (409 `CONFLICT` naming BR-139 when any log is restricted) and `excludeRestrictedFromSale`; the first sale path that draws on production logs MUST call one of them server-side, inside its own transaction, and add a `BR-139f` test on that path.

**Failure mode if unenforced.** Milk, meat or eggs from an animal still inside its medication withdrawal period are logged as freely sellable, putting non-compliant produce on the organic market.

**Test contract.** (`apps/api/src/modules/livestock/livestock.test.ts`)
- `BR-139a` `withdrawal_until >= loggedOn` with a client `restrictedFromSale: false` stores `true`.
- `BR-139b` An expired withdrawal (`withdrawal_until < loggedOn`) keeps the client's value.
- `BR-139c` No `animalId` keeps the client's value.
- `BR-139d` The withdrawal date is read with the animal row locked (`SELECT ... FOR UPDATE`) in the same transaction as the production-log insert (unit: one locked read inside one transaction), and against PostgreSQL a treatment whose withdrawal is written but not yet committed makes a concurrent produce request wait and then store `restricted_from_sale = true` (never a sellable row after the withdrawal committed).
- `BR-139e` A treatment with only a `meatWithdrawal` sets the animal's `withdrawalUntil`, and a `MILK` (or `WOOL`) log inside that window is stored restricted (the stricter one-date default above).
- `BR-139f` `assertProductionLogsSellable` throws 409 `CONFLICT` naming BR-139 when any log is restricted and passes an all-unrestricted (or empty) list; `excludeRestrictedFromSale` drops restricted logs and keeps order. No production caller exists yet (see "Sale paths").

---

### BR-140 — Breeding records exist only for female animals
| | |
|---|---|
| **Source** | `apps/mobile/src/roles/farmer/screens/farm/livestock/AnimalDetailScreen.tsx` (farmer app, added 2026-11-03); `db/migrations/0024_livestock.sql` (`withdrawal_until` comment); `db/migrations/0084_livestock_animal_records.sql` |
| **Status** | DERIVED (product decision pending) |
| **Layer** | Server-side: `livestock.service.ts`, after the ownership check |
| **Scope** | Track 1 |

**Rule.** `POST /farmers/me/livestock/animals/{animalId}/breeding-records` on an owned animal whose `gender` is `MALE` is 422 `VALIDATION_FAILED`, with a detail that names the rule. Ownership is checked first (BR-137), so a foreign or nonexistent animal is 404 whatever its gender. **BR-38 note.** Everything recorded is farmer-entered. `nextDueDate`, `followUpDate`, `nextCheckDate` and `expectedDeliveryDate` are stored values only: nothing schedules a reminder, raises a notification or generates advice from them.

**Failure mode if unenforced.** Heat, insemination, pregnancy and calving rows accumulate on bulls and rams, corrupting the herd's breeding history that the farmer and any certification audit rely on.

**Test contract.** (`apps/api/src/modules/livestock/livestock.test.ts`)
- `BR-140a` A breeding record on an owned `MALE` animal is 422 `VALIDATION_FAILED` and nothing is written; on a `FEMALE` animal it is created.
- `BR-140b` A breeding record on a foreign animal is 404, checked before the 422.

---

### BR-141 — The housing list compares each record's indoor space per animal with the configured standard
| | |
|---|---|
| **Source** | `apps/mobile/src/roles/farmer/screens/farm/livestock/AnimalDetailScreen.tsx` (farmer app housing tab, static "≥ 11 sq.ft NPOP minimum" box); `db/migrations/0084_livestock_animal_records.sql`; extends BR-137 |
| **Status** | DERIVED (product decision pending): the 11 sq.ft figure read off the mobile UI text is not from an NPOP document and is UNCONFIRMED, so NO value is seeded: until the owner confirms one the list still returns 200 with the records but gives no verdict (`spaceStandard: null`, every `meetsIndoorSpaceStandard: null`, BR-141c), never an invented number; whether it should differ by species is also open |
| **Layer** | Server-side: `livestock.service.ts` `listHousingRecords` (validation and comparison); `livestock.repo.ts` `getMinIndoorSpaceSqFtPerAnimal` (SQL read); `system_config.livestock_min_indoor_space_sqft_per_animal` |
| **Scope** | Track 1 |

**Rule.** `GET /farmers/me/livestock/animals/{animalId}/housing-records` returns `spaceStandard: { minIndoorSqFtPerAnimal } | null` beside `items` and `page`, and every item carries `meetsIndoorSpaceStandard: boolean | null`; both are null (no verdict) until the standard is configured.
1. **Threshold.** `minIndoorSqFtPerAnimal` is `system_config.livestock_min_indoor_space_sqft_per_animal`, square feet per animal, one value for every species (no per-species key exists in `system_config`). It is read on every list call, also for an empty page and for a foreign or nonexistent animal (so those still look exactly like an own animal with no housing, BR-137b). It must be a JSON number > 0 with at most two significant decimals (trailing zeros allowed); a missing row, `null`, a string, a boolean, an object or array, 0, a negative or a third decimal is treated as not configured: the list is still 200 with the records, `spaceStandard: null` and `meetsIndoorSpaceStandard: null` on every item, and no fallback constant is substituted (`BR-141c`). No migration seeds the key (the owner has not confirmed a value), so until an administrator sets it the housing list shows records without any verdict; this is deliberate, not a bug.
2. **Comparison.** `meetsIndoorSpaceStandard` is true when `indoorSpacePerAnimal`, converted to square feet, is >= the threshold; equality meets. Conversion is exact: 1 ft = 0.3048 m, so 1 sq.ft = 0.09290304 sq.m, and 1 acre = 43,560 sq.ft. Values (numeric(10,2)) and the threshold are compared in integer hundredths, never through a float conversion factor (`BR-141a`).
3. **Not a write rule.** The POST stores any positive indoor space as entered and its response carries no verdict; a barn below the standard is a fact to show the farmer, not an invalid request. Nothing is scheduled, notified or advised from the verdict (BR-38). Farm-side only (BR-16).

**Failure mode if unenforced.** The farmer app shows a hard-coded "NPOP minimum" that cannot be corrected without an app release, or a float conversion flips a barn sitting exactly on the line to the wrong side; if the standard is missing, a silent default would present an unconfirmed figure as a compliance verdict (hence null, not a guess).

**Test contract.** (`apps/api/src/modules/livestock/livestock.test.ts`)
- `BR-141a` Against an 11 sq.ft standard: 11 SQ_FT meets, 10.99 SQ_FT does not; 1.02 SQ_M (10.979 sq.ft) does not, 1.03 SQ_M (11.087 sq.ft) meets; 1 SQ_M meets 10.76 and fails 10.77; 0.01 ACRES (435.6 sq.ft) meets 435.6 and fails 435.61.
- `BR-141b` The list carries `spaceStandard.minIndoorSqFtPerAnimal` from `system_config` and changing it changes the verdicts; the response schema requires `spaceStandard` (object or null) and `meetsIndoorSpaceStandard` (boolean or null) on every item; an empty or foreign page still carries `spaceStandard`.
- `BR-141c` A missing or unusable value (absent, `null`, `"11"`, `true`, `{}`, `[11]`, 0, 0.00, -1, 11.005) gives 200 with the records, `spaceStandard: null` and a null verdict on every item (no number invented), also for a foreign animal; the value is read on every list and never on create; against PostgreSQL the key is absent after migration (so no verdict), a configured JSON number is honoured, and a deleted key or a string value returns to no verdict.

### BR-142 — Produce Control Calendar read-only views, scope, allow-list, and recorded-events tracking
| | |
|---|---|
| **Source** | Derived rule (added 2026-11-10): mobile `TohfaAdminDashboardScreen.tsx` (T:1143-2778) and `FarmerAdminDashboardScreen.tsx` (FA:2061-2160) Produce Control Calendar screens; `docs/rbac.json` `produce.calendar.view_consolidated`; aligns with BR-108a (farmer directory scope) and BR-57 (milestone tracking) |
| **Status** | DERIVED (scope confirmed by the owner 2026-11-10, P1 / BR-108a pattern; see open contradiction 37) |
| **Layer** | Server-side: `apps/api/src/modules/admin-produce/` (`adminProduceRepo`, `adminProduceService`, `adminProduceRouter`); no schema change |
| **Scope** | Track 1 |


**Extended 2026-12-07 by BR-255.** The calendar day events gain an `ACTIVITY` type (one per farm diary entry, with its category and sub-activity), every event item gains `activity` (null for the other types), and each month day gains an `activity` count. The day-events order gains a tie-breaker id. Records, totals and detail are unchanged.
**Rule.** `GET /v1/admin/produce/records`, `GET /v1/admin/produce/records/{id}`, `GET /v1/admin/produce/calendar`, `GET /v1/admin/produce/calendar/events`, and `GET /v1/admin/produce/filter-options` provide scoped, read-only produce and crop planting data for the admin Produce Control Calendar.
1. **Permission and grants.** Gated by `produce.calendar.view_consolidated`: SUPER_ADMIN `all`, TOHFA_ADMIN `all`, FARMER_ADMIN `view`, MAIN_WH_ADMIN `view`, SUB_WH_ADMIN `view`. FARMER and CUSTOMER roles have no grant (403). Unauthenticated requests are 401.
2. **Scope (BR-108a pattern).** A crop record is visible to the caller exactly when its farmer is visible to the caller in `GET /admin/farmers`:
   - SUPER_ADMIN, TOHFA_ADMIN, and MAIN_WH_ADMIN see all active, undeleted records.
   - FARMER_ADMIN sees only records belonging to farmers whose current `farmers.zone_id` matches one of the caller's assigned zones (`scope.zoneIds`).
   - SUB_WH_ADMIN sees only records belonging to farmers whose current `farmers.zone_id` belongs to zones associated with the caller's warehouse (`zones.warehouse_id = scope.warehouseId`).
   - Reuses `farmerScopeFilter` (shared with `admin-farmers`) so scoping logic is identical across admin modules. The zone is joined exactly as the farmer directory joins it (no `zones.deleted_at` condition), so a farmer whose zone was soft-deleted is visible here in exactly the cases it is visible in `GET /admin/farmers`.
3. **Row visibility.** A crop record is visible only when `farm_crops`, its `plots`, its `farms`, the associated `farmers` (and their login `users`) and its `crop_master` row all have `deleted_at IS NULL`, and the farmer is within the caller's scope.
4. **Absent, not forbidden.** An `id` outside the caller's scope, soft-deleted, or nonexistent returns 404 `NOT_FOUND` on detail reads (`GET /admin/produce/records/{id}`). In list queries, filter parameters (`farmerId`, `zoneId`) specifying an entity outside the caller's scope return an empty result (`items: []`, `total: 0`), never 403.
5. **Read-only and no auto-initialisation.** All endpoints are strictly read-only. No row is written to `farm_crop_milestones`, `audit_log`, or any other table. In particular, `GET /admin/produce/records/{id}` does not auto-initialize milestone templates (unlike farmer-facing crop detail, BR-57 rule 2); if no milestone rows exist, it returns `stages: []`.
6. **Field allow-list.** Response objects are explicitly mapped and parsed through strict Zod schemas. Sensitive farmer PII (mobile, email, Aadhaar, address), GPS coordinates (centroid_lat/lng, farm boundary, plot boundary), storage keys, and diary photos are never returned.
7. **Recorded events only.** Calendar month markers (`GET /admin/produce/calendar`) and calendar day events (`GET /admin/produce/calendar/events`) count and list only recorded historical events:
   - `planting`: `farm_crops.planted_on = date`
   - `growthStage`: `farm_crop_milestones.status = 'COMPLETED' AND completed_on = date` (only COMPLETED milestones count towards progress, BR-57 rule 3; PENDING and SKIPPED milestones are never counted even if they carry a date)
   - `harvest`: `farm_crops.actual_harvest_on = date`
   - `expected_harvest_on` is a forecast and is NEVER counted as a harvest or shown as an event marker (binding design footnote T:1391).
   - Day events are ordered by `eventType`, then record id, then the milestone id (several growth stages of one record can complete on the same date, so the milestone id is part of the keyset; the cursor is opaque).
8. **Filter options.** `GET /admin/produce/filter-options` returns active, undeleted `zones` within the caller's visibility scope (all for SA/TA/Main; assigned zones for Farmer Admin; warehouse zones for Sub WH Admin; none for a scoped caller with no assigned zone or warehouse), decided by the same scope fragment as the records, and active, undeleted `crop_master` rows.
9. **Validation.** `month` must be a real `YYYY-MM` month and `date` a real calendar date (`2026-02-30` is 422, never a database error); `includeTotal` accepts only `true` or `false`; `status` is one or more of `PLANNED`, `GROWING`, `HARVESTED`, `FAILED`, comma-separated or repeated; a cursor not issued by the endpoint and any unknown query parameter are 422 `VALIDATION_FAILED`.

**Failure mode if unenforced.** A Farmer Admin could inspect crop plantings and harvest schedules of farmers outside their assigned zones; forecasts could be presented as confirmed harvests; or sensitive farmer PII and GPS boundary data could leak through admin produce endpoints.

**Test contract.** (`apps/api/src/modules/admin-produce/admin-produce.test.ts`, PostgreSQL cases in `admin-produce.sql.test.ts`)
- `BR-142a` Farmer Admin sees only records of farmers in its assigned zones in records list, record detail, calendar month summary, day events, and filter-options; another zone's record id in detail read returns 404; filtering by another zone or out-of-scope farmerId returns empty list / zero total, not 403.
- `BR-142b` Sub WH Admin sees only records in its warehouse's zones; Super Admin, Tohfa Admin, and Main WH Admin see all; FARMER and CUSTOMER roles receive 403; unauthenticated requests receive 401 (problem+json); a farmer whose zone was soft-deleted is visible exactly as in the farmer directory.
- `BR-142c` `page.total` (when `includeTotal=true`) equals the exact count of records visible to the caller's scope and filters; out-of-scope records are never counted.
- `BR-142d` Soft-deleted `farm_crops`, `plots`, `farms`, `farmers`, and milestone rows are excluded from all lists, calendar markers, day events, and detail lookups.
- `BR-142e` Detail read on a record without milestones returns `stages: []` and writes 0 rows to `farm_crop_milestones` and `audit_log`.
- `BR-142f` Calendar month grid and day events count only recorded events (planting via `planted_on`, completed milestone via `completed_on`, harvest via `actual_harvest_on`); expected harvests produce no marker and no event; PENDING or SKIPPED milestones are excluded; paging the day events never drops or repeats an event when several stages of one record complete on the same date.
- `BR-142g` Allow-list enforcement: extra columns injected into the repository rows (mobile, email, centroid, boundaries, storage keys) do not appear in serialized responses and key sets match documented specification.
- `BR-142h` Input validation: invalid month format, invalid or impossible date, invalid UUIDs, invalid statuses, `includeTotal` other than true/false, limit < 1 or > 100, a forged cursor and unknown query parameters return 422 `VALIDATION_FAILED`.

### BR-143 — Zone derivation from taluk and application zone scoping
| | |
|---|---|
| **Source** | Owner decision 2026-11-11 (P0-06, P0-04, FR-FA02) |
| **Status** | ENFORCED (migration 0086_zone_taluks.sql, seed 005_zones.sql) |
| **Layer** | Server-side: `apps/api/src/modules/farmer-applications/` |
| **Scope** | Track 1 |

**Rule.** Every Nilgiris farmer belongs to exactly one zone derived from their taluk.
1. **Canonical mapping.** Table `zone_taluks` defines the canonical mapping from Nilgiris taluks to warehouse zones (`district = 'The Nilgiris'`, case-insensitive `lower(taluk)`).
   - Ooty zone (WH-OOTY): `Udhagamandalam`, `Ooty` (alias), `Kundah`
   - Coonoor zone (WH-COON): `Coonoor`
   - Kotagiri zone (WH-KOTA): `Kotagiri`
   - Gudalur zone (WH-GUDA): `Gudalur`, `Pandalur`
2. **Application submit.** On application submit (`POST /farmer-applications/{id}/submit`), the applicant's explicit choice (`personal.zoneId` from step 1) takes precedence. If omitted, the taluk from personal details is trimmed and resolved case-insensitively against `zone_taluks` for district 'The Nilgiris'. If resolved, `zone_id` is saved on `farmer_applications`. If neither resolves, `zone_id` remains null and is surfaced to admins.
3. **Application approval.** On approval (`POST /admin/farmer-applications/{id}/approve`):
   a. If `body.zoneId` is provided, validate it exists and is active (422 `VALIDATION_FAILED` if not).
   b. Else if `farmer_applications.zone_id` is set, use it.
   c. Else attempt to resolve from `farmer_applications.taluk` via `zone_taluks`.
   d. If STILL no zone is resolved, reject approval with 422 `ZONE_NOT_RESOLVED` and detail "Farmer address taluk '{taluk}' cannot be mapped to a zone. Please provide zoneId in the approval request." Do NOT create the `farmers` row with `zone_id = NULL`.
   e. The resolved `zone_id` is written onto `farmers.zone_id`.
4. **Scope confinement.** Admin application list and detail (`GET /admin/farmer-applications`, `GET /admin/farmer-applications/{id}`) are scoped by `zone_id`:
   - A Farmer Admin sees only applications whose `zone_id` matches their assigned zone;
   - Applications with no resolved `zone_id` are visible only to callers with `all` scope (Super Admin, TOHFA Admin).

**Failure mode if unenforced.** Farmers are approved with `zone_id = NULL`, becoming invisible to zone-scoped queries and Farmer Admin dashboards, breaking the 4-zone Nilgiris operating model.

**Test contract.** (`apps/api/src/modules/farmer-applications/farmer-applications.test.ts`)
- `BR-143a` All 5 Nilgiris taluks (+ alias) derive zone on submit; unmapped taluk leaves `zone_id` null.
- `BR-143b` Approval with no body `zoneId` uses derived zone and writes onto `farmers.zone_id`.
- `BR-143c` Explicit body `zoneId` overrides derived zone on approval.
- `BR-143d` Explicit unknown or inactive `zoneId` on approval returns 422.
- `BR-143e` Unmapped taluk on submit leaves `zone_id` null; approval without override returns 422 `ZONE_NOT_RESOLVED` with no farmer row created.
- `BR-143f` Scoped list and detail: Farmer Admin in Ooty cannot see Coonoor application; unmapped visible only to `all` scope (Super/TOHFA Admin).

---

### BR-144 — Payout dues settlement, item linkage, and dual-approval configuration
| | |
|---|---|
| **Source** | Owner decision 2026-11-11 (P0-10, P0-11, BR-31c, BR-72) |
| **Status** | ENFORCED (migration 0087_payouts_money_fixes.sql) |
| **Layer** | Server-side: `apps/api/src/modules/payouts/` |
| **Scope** | Track 1 |

**Rule.** Payouts link to one or more goods receipts via `payout_items`. The remaining due on any goods receipt is its accepted value (`price_per_kg * accepted_qty_kg`) minus the sum of linked items from non-failed payouts (status NOT IN (`FAILED`, `REVERSED`)).
1. **Dues calculation:** `GET /admin/payout-dues` returns goods receipts where `status IN ('ACCEPTED', 'PARTIALLY_ACCEPTED', 'QC_DONE')`, `accepted_qty_kg > 0`, and remaining due > 0. Once a goods receipt's remaining due reaches 0.00, it is fully settled and excluded from dues lists and totals.
2. **Item linkage and validation:** When items or dueIds are provided on payout creation:
   a. The payout `amount` must strictly equal the sum of item amounts. If not, reject with 422 `BAD_REQUEST`.
   b. Each item must reference a valid goods receipt belonging to the farmer.
   c. Each item's amount must be positive and must not exceed the remaining due for its goods receipt. If exceeded, reject with 422 `BAD_REQUEST`.
   d. Inside the same transaction, insert records into `payout_items (payout_id, goods_receipt_id, amount)`.
3. **Restoration on failure:** If a payout transitions to `FAILED` or `REVERSED`, its linked items are released and the remaining due on those goods receipts is restored.
4. **Configurable dual-approval threshold:** The `requires_dual_approval` flag is determined at insert time by comparing the payout amount against `system_config.payout_dual_approval_threshold`, stored directly in `payouts.requires_dual_approval` rather than hardcoded in the database schema.

**Failure mode if unenforced.** One approved payout permanently hides all past and future dues of a farmer regardless of amounts; payouts can settle more than the goods receipt value; and dual-approval thresholds cannot be modified via `system_config`.

**Test contract.** (`apps/api/src/modules/payouts/payouts.test.ts`)
- `BR-144a` Payout with items persists `payout_items` and reduces remaining due.
- `BR-144b` Payout creation fails with 422 if amount != sum of items.
- `BR-144c` Payout creation fails with 422 if item amount > remaining due.
- `BR-144d` Settling remaining due completely removes goods receipt from payout dues.
- `BR-144e` Failed payout restores remaining due for its goods receipt.
- `BR-31c` Changing `system_config.payout_dual_approval_threshold` changes `requires_dual_approval` on new payouts in DB.

---

### BR-145 — Batch 3: Zone derivation, audit-log transaction hardening, and payout export
| | |
|---|---|
| **Source** | Code review 2026-11-11 (P0-01, P0-02, P0-03, P0-04, P0-05, P0-06) |
| **Status** | ENFORCED (migration 0088_geographic_zones.sql) |
| **Layer** | Server-side: `apps/api/src/modules/` |
| **Scope** | Track 1 |

**Rule.**
1. **P0-01 (BR-19):** Farmer profile zone is derived from `geographic_zones` view (joining `zone_taluks` and `zones`) based on the farmer's explicit choice in registration or taluk (and district when provided). Kundah taluk maps to Ooty Zone via `zone_taluks`. If unmapped, approval without override throws 422 `ZONE_NOT_FOUND`.
2. **P0-02 (BR-auth):** `GET /v1/auth/me` includes a flat array `permissions: string[]` of permission codes granted to the user's role(s) by `docs/rbac.json`.
3. **P0-03 (BR-35b):** `createGoodsReceipt` calls `writeAuditLog(tx)` inside the database transaction; failure rolls back the goods receipt.
4. **P0-04 (BR-35c):** `createReturnRequest` calls `writeAuditLog(tx)` inside the database transaction; failure rolls back the return request.
5. **P0-05 (BR-learn-admin):** Admin learning hub routes (`GET /v1/admin/learning-hub` and `GET /v1/admin/learning-hub/:id`) require permission code `farmer.learning.manage`.
6. **P0-06 (BR-31d):** `GET /v1/admin/payouts/export` streams a CSV of payouts with columns `payout_number,farmer_name,amount,status,created_at` (amount formatted as ₹X.XX), gated by `report.export.file`.

---

### BR-146 — Farmer application lifecycle integrity, concurrency guards, keyset pagination, and response parity
| | |
|---|---|
| **Source** | Code review 2026-11-11 (P0-19, P0-27, P0-28, P0-29, P0-30, P0-31) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/farmer-applications/` |
| **Scope** | Track 1 |

**Rule.**
1. **P0-27 (State guards):** Draft applications (`is_draft=true`) cannot be approved, rejected, or requested info; attempts return 409 `INVALID_STATE_TRANSITION`. Since 2026-11-25 the stage rules of BR-214 and BR-217 apply on top of these guards (approval only from `FARM_VERIFICATION`; request-info only from `DOCS_REVIEW`/`FARM_VERIFICATION`, moving to the stored status `INFO_REQUESTED`). Terminal applications cannot be re-decided: approving an `APPROVED` application returns 409 `CONFLICT`; approving a `REJECTED` application returns 409 `INVALID_STATE_TRANSITION`; rejecting a `REJECTED` application returns 409 `CONFLICT`; rejecting an `APPROVED` application returns 409 `INVALID_STATE_TRANSITION`; requesting info on an `APPROVED` or `REJECTED` application returns 409 `INVALID_STATE_TRANSITION`.
2. **P0-19 (Concurrency-safe approval):** Approval acquires a row lock (`FOR UPDATE`) on the application row, checks state and existing farmer links inside the transaction, reuses any existing `tohfa_farmer_id` without reallocating, and updates with a status predicate. Concurrent approval attempts result in exactly 1 approved farmer, 1 TOHFA farmer ID, and 1 audit log entry; losing attempts receive 409 `CONFLICT`.
3. **P0-28 (Keyset cursor pagination):** Admin application listing uses opaque composite `(created_at, id)` keyset cursors (`tag: 'fa'`) matching `ORDER BY created_at DESC, id DESC`. Next-page navigation is deterministic across multiple pages sharing timestamps without skipped or repeated records.
4. **P0-29 (List filters):** `GET /v1/admin/farmer-applications` supports `zoneId` filtering, `q` text search across `full_name` and `mobile`, `pendingOnly` filter for active review applications, and accepts the full `ApplicationStatus` enum (including `DRAFT` and `INFO_REQUESTED`). By default, drafts are excluded.
5. **P0-30 (Reject reason validation):** `POST /v1/admin/farmer-applications/:id/reject` requires `reasonCode` (enum) and `reason` (string, 5–500 chars). Missing or short reasons fail with 422 `VALIDATION_FAILED`.
6. **P0-31 (Response mapping parity):** Admin application responses match OpenAPI schemas (`FarmerApplication` / `FarmerApplicationSummary`), returning `zoneId`, `village`, `areaAcres`, `slaDueAt`, `documentsComplete`, `tohfaFarmerId`, `decidedAt`, `decidedBy`, `rejectionReason`, `infoRequest`, and `reviewHistory`.

**Test contract.**
- `BR-146a`: Draft applications return 409 `INVALID_STATE_TRANSITION` on approve, reject, or request-info.
- `BR-146b`: Terminal applications cannot be transitioned or re-decided: 409 on invalid status transitions.
- `BR-146c`: Concurrent approvals of the same application yield 1 farmer row, 1 TOHFA ID, 1 audit entry, and 409 on the competing request.
- `BR-146d`: Keyset cursor pagination correctly pages through >= 3 pages of applications with identical timestamps.
- `BR-146e`: Filters by zoneId, q (name and mobile), pendingOnly, and status work as specified, with drafts excluded by default.
- `BR-146f`: Rejection requires reasonCode and reason (5-500 chars); returns 422 if invalid or missing.
- `BR-146g`: Application detail and summary responses include all OpenAPI parity fields and review history.

---

### BR-147 — Admin rating tier and audit compliance tier configuration read
| | |
|---|---|
| **Source** | Code review 2026-11-16 (P0-50) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/tier-config/` |
| **Scope** | Track 1 |

**Rule.**
`GET /admin/rating-tiers` and `GET /admin/audit-tier-thresholds` return the current active generation of `rating_tier_config` (the latest generation with `effective_from <= CURRENT_DATE`). Both endpoints require authentication and SUPER_ADMIN authorization (`farmer.rating.configure_tiers` and `audit.tier.configure_thresholds` respectively); unauthorized roles receive 403 `FORBIDDEN`.

**Test contract.**
- `BR-147a`: GET returns the current tier generation with 4 contiguous bands covering 0-100.
- `BR-147b`: Unauthorized callers receive 403 `FORBIDDEN`.

---

### BR-148 — Channel allocation configuration read
| | |
|---|---|
| **Source** | Code review 2026-11-16 (P0-50) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/allocations/` |
| **Scope** | Track 1 |

**Rule.**
`GET /admin/allocation-config` returns the current channel percentages for all 4 channels (`ONLINE`, `LIVE_MARKET`, `RESERVE`, `BUFFER`) totaling 100%. An optional `cropId` query parameter returns crop-specific percentages when configured, falling back to the default channel allocation when not configured. Gated by `allocation.channel_percentage.set`.

**Test contract.**
- `BR-148a`: GET returns 4 channels totaling 100% and effective date.
- `BR-148b`: Unauthorized callers receive 403 `FORBIDDEN`.

---

### BR-149 — Admin code generation safety, concurrency lock, and uniqueness conflict handling
| | |
|---|---|
| **Source** | Code review 2026-11-16 (Batch 6) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/warehouse-ops/`, `apps/api/src/modules/admin-accounts/` |
| **Scope** | Track 1 |

**Rule.**
Admin profile creation generates unique `admin_code` identifiers (`SWA-` for Sub Warehouse Admins, `ADM-` for general admin accounts) using `pg_advisory_xact_lock` over `admin_profiles.admin_code` and derives the next code using `MAX(existing suffix, sequence.nextval)`. Code numbers are padded to at least 3 digits without truncation when exceeding 999 (`padStart(3, '0')`). Any `admin_profiles_admin_code_key` uniqueness constraint conflict is caught and translated to a 409 `CONFLICT` response, never surfacing as a 500 `INTERNAL` error.

**Test contract.**
- `BR-149a`: Parallel admin creation produces distinct admin codes without collision.
- `BR-149b`: An admin code unique violation translates to 409 `CONFLICT`.

---

### BR-150 — Crop taxonomy screen parity fields and unique code generation
| | |
|---|---|
| **Source** | Code review 2026-11-16 (Batch 6 / P0-51) |
| **Status** | ENFORCED |
| **Layer** | Database (`0090_crop_taxonomy_fields.sql`), Server-side: `apps/api/src/modules/crops/` |
| **Scope** | Track 1 |

**Rule.**
Crop master entities maintain screen parity with the admin Crop Data management interface:
1. `code`: A human-readable crop code (e.g. `CRP-001`), server-generated, sequential and strictly unique. Generation uses `pg_advisory_xact_lock` over `crop_master.code` with suffix derivation combining existing max code and `crop_code_seq`, padded to at least 3 digits. A database trigger acts as safety fallback for raw inserts.
2. Metadata fields: `grade_system` (preset label metadata, strictly descriptive and never altering operational grades `GRADE_1`..`REJECT`), `duration_days` (text range, e.g. "90 - 120 days"), `storage_temp` (text e.g. "10°C - 12°C, 85-90% RH"), `description` (text).
3. `deactivation_reason`: Persisted when `isActive: false` (retiring a crop type).
4. `created_by`: UUID FK to `users(id)`, capturing the admin user who created the crop type.
5. **Response fields (`BR-150n`, added 2026-11-24 — owner to sign off).** Every `CropMaster` response carries `createdAt` (ISO-8601, always present) and `updatedAt` (ISO-8601, `null` until the first edit; stamped by the generic `app_touch_updated_at` trigger), so the admin screen can show "Updated" and compute "Recently added (7d)". It carries `createdByName`, the creator's `users.full_name`, beside — never instead of — the `createdBy` uuid; it is `null` when `created_by` is `NULL` (seeded or legacy crops) or the user row is gone. `createdByName` is an admin-staff identity and is returned only by the admin endpoints (`GET/POST/PATCH /admin/crop-master`), never by the farmer-facing `GET /farmers/me/crop-master`. The create body accepts `gradeSystem`, `durationDays`, `storageTemp` and `description`, and the update body those four plus `deactivationReason`, `comingTomorrow` and `isUnsalable`, exactly as the implementation does. `hsn_code` remains outside the response allow-list. No migration: every column already exists.

**Extended 2026-12-08 by BR-263.** Create/update accept `imageUploadId`; every crop master response (admin and farmer) carries `imageUrl` (signed URL or null).

**Extended 2026-12-08 by BR-257.** The admin create and update bodies gain `family`, `classification`, `variety`, `suitableZones`, `suitableSoils`, `notes` and `growthStages` (the crop's own milestone template), and the admin responses carry them; the farmer-facing list is unchanged.

**Test contract.**
- `BR-150a`: Creating a crop accepts metadata fields, generates unique sequential code, records creator, and returns in response.
- `BR-150b`: Patching a crop updates metadata and records `deactivationReason` when retiring (`isActive: false`).
- `BR-150n` (`apps/api/src/modules/crops/crops.test.ts`): the create body accepts the four taxonomy fields and still rejects `hsnCode`; the response schema requires `createdAt` and carries `updatedAt` and `createdByName`; the repo selects `created_at`/`updated_at` and joins `users` for the name on list, find, INSERT ... RETURNING and UPDATE ... RETURNING; a NULL creator maps to `createdByName: null` and a never-edited row to `updatedAt: null`; the farmer-facing list omits `createdByName`; against Postgres the name equals `users.full_name` and `updated_at` is stamped by the first edit.

---

### BR-151 — Admin Order Cancellation lifecycle, status history, audit log, idempotency, and RBAC
| | |
|---|---|
| **Source** | Code review 2026-11-16 (Batch 7 / P0-60) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/orders/` |
| **Scope** | Track 1 |

**Rule.**
An authorized administrator can cancel an order via `POST /admin/orders/{id}/cancel` prior to completion:
1. Permission `order.cancel` (SUPER_ADMIN: all, TOHFA_ADMIN: all, MAIN_WH_ADMIN: all, SUB_WH_ADMIN: own). Outside scope is 404 (BR-30).
2. Requires `{ reason: string }` (1-500 chars).
3. An order in `DELIVERED` or `PICKED_UP` status cannot be cancelled (409 `INVALID_STATE_TRANSITION`).
4. Updates `orders.status` to `CANCELLED`, persists `cancellation_reason`, and sets `cancelled_at = now()`.
5. Inside the same database transaction, appends to `order_status_history` (`from_status`, `to_status = 'CANCELLED'`, `changed_by = actor.userId`, `note = reason`) and writes an `audit_log` row with action `order.cancel`.
6. Honours `Idempotency-Key`: Replaying the request with the identical key returns the stored response without duplicate history or audit entries.

**Test contract.**
- `BR-151a`: Cancelling an order updates status to `CANCELLED`, records `cancellation_reason`, status history, and audit log.
- `BR-151b`: Sub Warehouse Admin is confined to own warehouse (other warehouse is 404).
| **Source** | Code review 2026-11-16 (Batch 7 / P0-60) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/orders/`, `apps/api/src/modules/warehouse-ops/` |
| **Scope** | Track 1 |

**Rule.**
Reporting an issue against an order via `POST /admin/orders/{id}/issues`:
1. Requires `warehouse.issue.manage` permission within caller's warehouse scope.
2. Accepts `{ lineItemIds?: string[], issueType: string, description: string }`.
3. Records an issue directly in `warehouse_issues` linked to the order (`order_id`, `order_line_ids`), auto-generates a sequential `issue_number` (`ISS-xxxx`), and sets category (`QUALITY` or `OTHER`).
4. Writes an audit log row and returns `{ id, issueNumber, status }` so the admin screen can navigate directly to `M4S09`.
5. Honours `Idempotency-Key`: Replaying returns the stored response without creating a second issue.

**Test contract.**
- `BR-152a`: Submitting an order issue records into `warehouse_issues` with order reference and returns `{ id, issueNumber, status }`.
- `BR-152b`: Warehouse scope is strictly enforced (Sub WH Admin cannot report an issue against another warehouse's order).
- `BR-152c`: Replay with `Idempotency-Key` is idempotent and creates exactly one issue.

---

### BR-153 — Admin Order Detail response parity and item identification
| | |
|---|---|
| **Source** | Code review 2026-11-16 (Batch 7 / P0-61) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/orders/` |
| **Scope** | Track 1 |

**Rule.**
The `AdminOrderDetail` response on `GET /admin/orders/{orderId}`:
1. Exposes `pickupType` (`'WAREHOUSE_PICKUP'` or `'HOME_DELIVERY'`) and `notes` (`cancellation_reason` or notes text).
2. Each item in `items[]` exposes `id` (`order_items.id`), enabling client-side reconciliation with RMA return items without array-position matching.
3. Each event in `timeline[]` exposes `actor` (`users.full_name`) and `note` (`order_status_history.note`).
4. `GET /admin/orders` list items expose both `buyerName` and `customerName`, and `packedAt`.

**Test contract.**
- `BR-153a`: Order detail response includes `pickupType`, `notes`, item `id`, and timeline `actor` + `note`.
- `BR-153b`: Order list items expose `buyerName`, `customerName`, and `packedAt`.

---

### BR-154 — Admin Returns queue search, warehouse scoping, and KPI status summary
| | |
|---|---|
| **Source** | Code review 2026-11-16 (Batch 7 / P0-62) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/returnRequests/` |
| **Scope** | Track 1 |

**Rule.**
`GET /admin/returns`:
1. Accepts `q` (1-100 characters, literal substring search over order number, customer name, and return reference/reason).
2. Accepts `warehouseId` filter, narrowing returns to those originating from orders of that warehouse.
3. Returns a `summary` object containing counts for the 4 KPI tiles: `pending`, `underReview`, `approved`, `refundPending`.
4. Returns each row with `customerName` and `orderNumber`.

**Test contract.**
- `BR-154a`: `GET /admin/returns` filters by `q` and `warehouseId`.
1. Support `issueCategory`, `issueTicket`, `requestedResolution`, `customerEvidence` array, `inspectionNotes`, and `inspectionPhotos` array.
2. Computes `returnWindowEligible` boolean indicating whether the return was requested within the valid return window (7 days from order placement/completion).
3. Computes `projectedRefundAmount` and `projectedRefundMethod` prior to refund execution.

**Test contract.**
- `BR-155a`: Creating and inspecting a return accepts extended fields and customer evidence.
- `BR-155b`: Return detail response calculates `returnWindowEligible`, `projectedRefundAmount`, and `projectedRefundMethod`.

---

### BR-156 — Admin Order Stock Check per-line availability and warehouse shortage evaluation
| | |
|---|---|
| **Source** | Code review 2026-11-16 (Batch 7 / P0-64) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/orders/` |
| **Scope** | Track 1 |

**Amended 2026-12-15: the per-line maths below is superseded by BR-320** (owner decision). The old definition compared the ordered quantity with the shelf after checkout had already taken the order's stock off it, so it reported shortages that did not exist. Items 1 and 3 stand; the field meanings are BR-320 item 4.

**Rule.**
`GET /admin/orders/{id}/stock-check`:
1. Requires `order.list.view_all` within caller's warehouse scope.
2. ~~Computes per order line in the fulfilling warehouse: `availableStockKg` = shelf `qty_available`; `reservedKg` = allocation reservations; `availableKg` = max(0, availableStockKg − reservedKg); `shortageKg` = max(0, orderedKg − availableKg).~~ Superseded: see BR-320.
3. Returns overall status: `'AVAILABLE'` if all lines are in stock; `'INSUFFICIENT'` if any line has a shortage.

**Test contract.**
- `BR-156a`: Stock check calculates ordered, available, reserved, and shortage per line.
- `BR-156b`: Stock check returns `AVAILABLE` when sufficient stock exists and `INSUFFICIENT` when a shortage exists.

---

### BR-157 — Delivery Partners CRUD, active status, and soft-delete protection
| | |
|---|---|
| **Source** | Owner decision 2026-11-16 (Batch 8 / P0-71) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/delivery-partners/` |
| **Scope** | Track 1 |

**Rule.**
1. Delivery partners are managed under permission `delivery.partner.manage` (SUPER_ADMIN, TOHFA_ADMIN, MAIN_WH_ADMIN, SUB_WH_ADMIN holding `all`, as delivery partners are a shared pool without `warehouse_id`).
2. `name` and `phone` are mandatory non-empty strings; `vehicleRef` is optional string.
3. Listing `GET /admin/delivery-partners` returns active partners (`is_active = true` and `deleted_at IS NULL`).
4. Creating `POST /admin/delivery-partners` returns 201 with the created partner.
5. Updating `PATCH /admin/delivery-partners/{id}` modifies fields (`name`, `phone`, `vehicleRef`, `isActive`).
6. Deletion is soft delete only (`is_active = false`, `deleted_at = now()`). A partner referenced by an order must never be hard-deleted.
7. Mutations write an audit log entry under actionCode `delivery.partner.manage`.

**Test contract.**
- `BR-157a`: `GET /admin/delivery-partners` lists active delivery partners only; inactive and soft-deleted are excluded.
- `BR-157b`: `POST /admin/delivery-partners` validates required name and phone; creates partner and logs audit row.
- `BR-157c`: `PATCH /admin/delivery-partners/{id}` updates fields and supports soft-delete; 404 for unknown id.
- `BR-157d`: Hard deletion of a partner referenced by an order is prevented.
- `BR-157e`: RBAC enforcement: caller requires `delivery.partner.manage`.

---

### BR-158 — Delivery Slots reference list and per-warehouse capacity tracking
| | |
|---|---|
| **Source** | Owner decision 2026-11-16 (Batch 8 / P0-72) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/orders/` |
| **Scope** | Track 1 |

**Rule.**
1. `GET /admin/delivery-slots` returns the fixed 3 reference windows (`MORNING_8_12`, `AFTERNOON_12_4`, `EVENING_4_8`).
2. When optional query parameters `warehouseId` (UUID) and `date` (`YYYY-MM-DD`) are provided, slots are enriched with per-warehouse capacity from the `delivery_slots` table:
   - `capacityOrders`: configured maximum orders for that slot on that date (default 0 if no row configured).
   - `bookedOrders`: number of orders currently booked.
   - `availableOrders`: $\max(0, \text{capacityOrders} - \text{bookedOrders})$.
   - `isActive`: boolean status of the slot.
3. Accessible by roles with order read access (`order.list.view_all` or `order.dispatch`).

**Test contract.**
- `BR-158a`: `GET /admin/delivery-slots` without query parameters returns the 3 fixed slot reference windows.
- `BR-158b`: `GET /admin/delivery-slots?warehouseId=...&date=...` returns slot availability and capacity metrics from `delivery_slots`.

---

### BR-159 — Order Delivery Dispatch lifecycle, partner assignment, and state machine enforcement
| | |
|---|---|
| **Source** | Owner decision 2026-11-16 (Batch 8 / P0-73, P0-74) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/orders/fulfilment` |
| **Scope** | Track 1 |

**Rule.**
1. `POST /admin/orders/{id}/dispatch` supports dual fulfilment:
   - For `fulfilment_type = 'PICKUP'`: Transitions `PACKED` -> `READY_FOR_PICKUP`. Order MUST be in `PACKED` status; attempting to dispatch a non-PACKED order (e.g. `CONFIRMED`) returns 409 `INVALID_STATE_TRANSITION`. Body must not supply a delivery partner; supplying a delivery partner or attempting delivery dispatch returns 409 `INVALID_STATE_TRANSITION`.
   - For `fulfilment_type = 'DELIVERY'`: Accepts `{ deliveryPartnerId, vehicleNumber?, slot? }`. Validates that the partner exists and is active. Order MUST be in `PACKED` status. Transitions `PACKED` -> `OUT_FOR_DELIVERY`. Persists `delivery_partner_id` on the order (and `delivery_slot` if specified).
2. Slot locking and capacity semantics:
   - Dispatch cannot change the customer-booked delivery slot: if `input.slot` differs from `order.deliverySlot`, the call is rejected with 409 `INVALID_STATE_TRANSITION`.
   - If the order has no slot previously booked (e.g. legacy delivery order), dispatch verifies capacity against `delivery_slots` for that warehouse, date, and slot, increments `booked_orders`, and books it. If the slot is full (`booked_orders >= capacity_orders`), it is rejected with 409 `CONFLICT`.
3. Status transition records an `order_status_history` row with actor and transition note, and writes an `audit_log` row with `actionCode: 'order.dispatch'` inside the same database transaction. On 409 refusal, no status history or audit log rows are written.
4. Emits tracking event `OUT_FOR_DELIVERY` to order events emitter.
5. Requires header `Idempotency-Key` (BR-118).
6. `GET /admin/orders/{id}` returns:
   - When `fulfilment_type = 'DELIVERY'`: `fulfilmentType: 'DELIVERY'`, `deliveryAddress` (`{ line1, line2, city, district, state, pincode, lat, lng }`), `deliveryPartner` (`{ id, name, phone, vehicleRef }` or null), and `deliverySlot`.
   - When `fulfilment_type = 'PICKUP'`: `fulfilmentType: 'PICKUP'`, `deliveryAddress: null`, and `deliveryPartner: null`.

**Test contract.**
- `BR-159a`: Dispatching a `DELIVERY` order transitions `PACKED` -> `OUT_FOR_DELIVERY`, assigns partner and slot, writes history and audit log.
- `BR-159b`: Attempting to dispatch a `PICKUP` order with delivery partner or to delivery status returns 409 `INVALID_STATE_TRANSITION`. Attempting to dispatch a non-PACKED pickup order (e.g. `CONFIRMED`) returns 409 `INVALID_STATE_TRANSITION`. On refusal, 0 new rows are written to `order_status_history` and `audit_log`.
- `BR-159c`: Delivery dispatch honours `Idempotency-Key` and returns identical response on replay.
- `BR-159d`: `AdminOrderDetail` exposes `deliveryAddress` and `deliveryPartner` for delivery orders, and nulls them for pickup orders.
- `BR-159e`: Dispatch cannot change the customer-booked delivery slot (409 `INVALID_STATE_TRANSITION`); an unbooked delivery order with no `delivery_date` returns 409 `INVALID_STATE_TRANSITION` and writes nothing; unbooked delivery orders with a delivery date check capacity and book the slot, refusing with 409 `CONFLICT` if full.

---

### BR-160 — Customer Creation, Profile Management, Role Merging, and GSTIN Governance
| | |
|---|---|
| **Source** | Owner decision 2026-11-16 (Batch 9 / Add Customer form & GSTIN enablement) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/customers/` |

1. **Customer Record Creation (`POST /admin/customers`):**
   - Authorized by `customer.record.create` permission (`SUPER_ADMIN` and `TOHFA_ADMIN`).
   - Generates sequential customer code in format `CUST-XXXX` under advisory transaction lock (`customer_code_seq`).
   - Customer is created in `ACTIVE` status with no password hash (logs in via standard mobile OTP challenge).
   - Automatically initializes customer wallet with zero ledger balance and creates default customer address if provided.
   - Requires non-empty `businessName` for `B2B` and `HORECA` customer types; `RETAIL` does not require `businessName`.
   - Validates optional `businessType` (free text), `preferredWarehouseId` (must exist and be active), and GSTIN format/uniqueness.

2. **Mobile Collision and Role Merging:**
   - If mobile already belongs to an active customer, rejects with 409 `CONFLICT`.
   - If mobile belongs to an administrative account (`SUPER_ADMIN`, `TOHFA_ADMIN`, `MAIN_WH_ADMIN`, `SUB_WH_ADMIN`), rejects with 409 `CONFLICT` under BR-135 role exclusivity.
   - If mobile belongs to a live farmer or farmer admin account, reuses the existing user record, attaches the `CUSTOMER` role, records `customer.role_attached` audit log, and returns 201 with `linkedToExistingUser: true`.
   - If mobile belongs to a soft-deleted user, creates a fresh user row (preserving BR-34: reactivation is Super Admin only) and returns 201 with `linkedToExistingUser: false`.

3. **Customer Profile Edit (`PATCH /admin/customers/:id`):**
   - Authorized by `customer.profile.edit` permission (`SUPER_ADMIN` and `TOHFA_ADMIN`).
   - Allows updating `name`, `email`, `businessType`, `customerType`, `businessName`, `preferredWarehouseId`, and `address`.
   - Enforces business name requirement when switching to or maintaining `B2B`/`HORECA` (422 `VALIDATION_FAILED` on missing/empty business name).
   - `mobile` is locked and cannot be edited per BR-33 (rejected with 422 if sent).
   - Updating `gstin` is strictly gated by the resolved scope of `customer.gst_details.manage` (403 `FORBIDDEN` if actor lacks mutating scope).
   - Changing `gstin` resets `gst_verified = false`.
   - Records `customer.profile.edit` audit log.

4. **Read Payloads & Privacy:**
   - Detail (`GET /admin/customers/:id`): exposes `customerType`, `businessName`, `businessType`, `gstin`, and `gstVerified`. Masks mobile for warehouse-scoped actors (BR-92).
   - List (`GET /admin/customers`): row exposes `customerType` and `businessName`.

**Test contract.**
- `BR-160a`: POST /admin/customers creates user, customer, wallet, address, generates `CUST-XXXX`, records audit log, returns 201 with `linkedToExistingUser: false`. Rejects actors without `customer.record.create` with 403.
- `BR-160b`: Mobile collisions on POST: live customer -> 409 `CONFLICT`; live farmer -> merges user, attaches `CUSTOMER` role, records `customer.role_attached`, returns 201 with `linkedToExistingUser: true`; live admin -> 409 `CONFLICT` under BR-135; soft-deleted user -> inserts fresh user row, returns `linkedToExistingUser: false`.
- `BR-160c`: Business name requirement: B2B/HORECA without `businessName` returns 422 `VALIDATION_FAILED`. RETAIL does not require businessName.
- `BR-160d`: GSTIN format and uniqueness: invalid format returns 422; duplicate GSTIN returns 409 `CONFLICT`.
- `BR-160e`: PATCH /admin/customers/:id: updates name, email, businessType, address; rejects mobile with 422; editing GSTIN without `customer.gst_details.manage` returns 403 `FORBIDDEN`; editing GSTIN with permission resets `gst_verified = false`.
- `BR-160f`: Detail and list read payloads include `customerType`, `businessName`, `businessType`, `gstin`, `gstVerified` (detail) and `customerType`, `businessName` (list), with BR-92 mobile masking.

---

### BR-161 — Zone Reference Surface and Farmer Admin Geographic Scoping
| | |
|---|---|
| **Source** | Owner decision 2026-11-17 (Batch 10 / Zones Priority 1) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/zones/` |

1. **Zone Reference List (`GET /admin/zones`):**
   - Authorized by `zone.view` permission (`SUPER_ADMIN`, `TOHFA_ADMIN`, `MAIN_WH_ADMIN`, `SUB_WH_ADMIN` held at `all`; `FARMER_ADMIN` held at `own`).
   - Rejects unauthenticated callers with 401; rejects `FARMER` and `CUSTOMER` with 403 `FORBIDDEN`.
   - Filtering: defaults to live active zones (`is_active = true` and `deleted_at IS NULL`); supports `status=ACTIVE|INACTIVE|ALL` and `warehouseId=<uuid>`.
   - Derives `shortCode` in code from zone `code` (e.g. `ZONE-OOTY` -> `OOT`, `ZONE-COON` -> `COO`, `ZONE-KOTA` -> `KOT`, `ZONE-GUDA` -> `GUD`).
   - Aggregates mapped taluks from `zone_taluks` ordered alphabetically (`taluks: string[]`).
   - Strict allow-list response: `id`, `code`, `shortCode`, `name`, `warehouseId`, `warehouseName`, `description`, `taluks`, `isActive`, `createdAt`. Does not expose internal or manager fields on the list item.
   - Farmer Admin Scoping: `FARMER_ADMIN` holding `own` scope sees only zones assigned to their account (`user_roles.zone_id`).

2. **Zone Detail & Personnel Resolution (`GET /admin/zones/:id`):**
   - Authorized by `zone.view` permission.
   - Non-existent or soft-deleted (`deleted_at IS NOT NULL`) zones return 404 `NOT_FOUND`.
   - Farmer Admin Scoping: an authenticated `FARMER_ADMIN` requesting a zone outside their assigned zone set receives 404 `NOT_FOUND`, never 403 (CLAUDE.md: out-of-scope resources do not exist in the caller's view).
   - Resolves active zone manager (`manager: { userId, fullName, mobile } | null`) by joining `user_roles` (`role_code = 'FARMER_ADMIN'`, `valid_to IS NULL`) and `users` (`status = 'ACTIVE'`, `deleted_at IS NULL`).
   - Mobile Privacy (BR-92): manager `mobile` is masked (`*********XXXX`), never leaking the raw phone number.
   - Strict allow-list response: `id`, `code`, `shortCode`, `name`, `warehouseId`, `warehouseName`, `description`, `taluks`, `manager`, `isActive`, `createdAt`.

**Test contract.**
- `BR-161a`: `GET /admin/zones` returns 401 unauthenticated, 403 for FARMER and CUSTOMER, 200 with all 4 canonical seed zones for administrative roles, derives `shortCode`, aggregates ordered taluks, supports `warehouseId` and `status` filters, filters to assigned zone for `FARMER_ADMIN`, and conforms strictly to the allow-list shape.
- `BR-161b`: `GET /admin/zones/:id` returns 401 unauthenticated, 403 for FARMER and CUSTOMER, 404 for unknown or soft-deleted zone, 404 for FARMER_ADMIN reading outside assigned zone, resolves active manager with BR-92 masked mobile (or null), and conforms strictly to the allow-list shape.

---

### BR-162 — Market Day Schedule Management
| | |
|---|---|
| **Source** | Owner decision 2026-11-17 (Batch 11 / Antigravity Gap 8) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/market-days/` |

1. **Market Days Schedule (`GET /admin/market-days`):**
   - Authorized by `market.schedule.manage` permission.
   - Filterable by `warehouseId`, `from`, `to`. Excludes soft-deleted records.
2. **Market Day Creation & Mutation (`POST /admin/market-days`, `PATCH /admin/market-days/:id`):**
   - Validates time window (`startTime < endTime`) and valid warehouse.
   - Authorized by `market.schedule.manage`.

**Test contract.**
- `BR-162a`: Creates, lists, and patches market days schedule with proper validation and role authorization.

---

### BR-163 — Order Queue Summary Breakdown
| | |
|---|---|
| **Source** | Owner decision 2026-11-17 (Batch 11 / Antigravity Gap 7) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/orders/fulfilment.routes.ts` |

1. **Order Summary (`GET /admin/orders/summary`):**
   - Authorized by `order.list.view_all` permission.
   - Returns order counts aggregated by `status` and `warehouseId`.
   - Strictly confined by the caller's warehouse scope (Sub Warehouse Admin sees only its own warehouse).
   - Also returns `stockShortageOrders` (added 2026-12-15): the CONFIRMED orders in the same scope and filters with a stock shortage, defined by BR-320.

**Test contract.**
- `BR-163a`: Returns accurate counts grouped by status and warehouse with scope isolation.

---

### BR-164 — Stock Adjustment Evidence Photos and Stable Reference Code
| | |
|---|---|
| **Source** | Owner decision 2026-11-17 (Batch 11 / Antigravity Gaps 9 & 15) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/stock-adjustments/` |

1. **Stable Adjustment Code:**
   - Every stock adjustment receives a readable, sequential identifier (e.g. `ADJ-000128`) generated via database sequence `stock_adjustment_code_seq`.
2. **Evidence Photos (`POST /admin/stock-adjustments/:id/evidence`):**
   - Attaches photo evidence to a stock adjustment.
   - Strips EXIF and GPS metadata prior to blob storage (BR-16).
   - Authorized by `inventory.stock_adjustment.create`.

**Test contract.**
- `BR-164a`: Attaches evidence with EXIF stripping and returns sequential adjustment codes.

---

### BR-165 — Critical Stock Threshold and Health Metrics
| | |
|---|---|
| **Source** | Owner decision 2026-11-17 (Batch 11 / Antigravity Gap 10) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/inventory-overview/` |

1. **Critical Stock Count:**
   - `GET /admin/inventory/overview` reports `criticalStockCount` representing warehouse + crop + grade groups whose active stock is below `system_config.critical_stock_threshold_kg`.
   - Reports `thresholds.criticalStockThresholdKg` alongside low stock threshold.

**Test contract.**
- `BR-165a`: Accurately counts inventory groups below critical threshold within caller's warehouse scope.

---

### BR-166 — Per-Warehouse and Per-Produce Allocation Configuration
| | |
|---|---|
| **Source** | Owner decision 2026-11-17 (Batch 11 / Antigravity Gaps 11 & 12) |
| **Status** | ENFORCED |
| **Layer** | Server-side: `apps/api/src/modules/allocations/` |

1. **Multidimensional Allocation Splits:**
   - Supports allocation percentage configuration partitioned by `(effective_from, warehouse_id, crop_id, grade)`.
   - Super Admin only (`allocation.channel_percentage.set`).
   - Querying `GET /admin/allocation-config` with `warehouseId`, `cropId`, `grade` resolves from most specific override to global default.
   - Sum guard enforces all 4 channel percentages sum to exactly 100%.

**Test contract.**
- `BR-166a`: Sets and queries per-warehouse and per-produce allocation configuration with exact 100% sum guard.

---

### BR-142 — A certificate's document is read only through a short-lived signed URL, issued to the farmer who uploaded it
| | |
|---|---|
| **Source** | Specification gap, 2026-11-11: the farmer app's Certifications "View" opened the certificate's `documentUrl`, the permanent storage URL from `POST /uploads/sign`, which is not readable (private container; in dev nothing served `/storage/*`, so every View was a 404). Extends BR-36 and BR-54's signed-URL doctrine (BR-54c) to every certificate, not only the first one shown in `GET /farmers/me/documents`. |
| **Status** | DERIVED |
| **Layer** | Server-side, `GET /farmers/me/certifications/{id}/document` (`certification.manage_own`, FARMER `own`): `certificationsService.getMyCertificationDocument`, `certificationsRepo.findOwnCertificateDocument` / `isUploadOwnedBy`. Dev/test storage: `BlobStorage.storageKeyFromUrl`, the HMAC-signed local read URL (`LocalDiskBlobStorage` / `InMemoryBlobStorage`) and `GET /storage/*` (`apps/api/src/storage/storage.routes.ts`). Mobile: `getCertificationDocumentReadUrl` (farmer `api/farmer.ts`), fetched on each View tap. |
| **Scope** | Track 1 |

**Rule.**
1. **Own certificate only (`BR-142b`).** The endpoint answers for the caller's own live certificate. Another farmer's certificate, a soft-deleted one (BR-50), an unknown id and a certificate with no document are all 404 `NOT_FOUND`, never 403 (BR-36).
2. **Signed, short-lived (`BR-142a`).** The response is `{ readUrl, expiresAt }` only: a signed read URL valid for 15 minutes (BR-54c's lifetime) and its expiry. The stored permanent URL and the storage key are never returned; the response carries `Cache-Control: no-store`. The app requests a fresh URL on every View and never logs or displays it.
3. **The file must be the caller's upload (`BR-142c`).** `documentUrl` is client input. A key is derived from it only when it is this platform's own storage URL (or a bare key); an external URL, a non-storage path or a `..` segment is 404 and never fetched or echoed. The key is signed only when a live `uploads` row for exactly that key has `uploaded_by` = the caller, so a farmer cannot record another user's upload on their certificate and read it.
4. **Dev/test storage serves only signed reads (`BR-142d`).** Without Azure, read URLs are `/storage/<key>?expires=<ISO>&sig=<HMAC-SHA256 over key and expiry>`, and `GET /storage/*` returns the bytes `PUT /v1/uploads/mock/*` stored only for an unexpired, exact signature; the unsigned permanent URL, a tampered or expired signature, another key and a missing file are the same 404. PDFs and images are served inline with their type, anything else as an `application/octet-stream` attachment, never cached. With Azure configured the read URL is an Azure read SAS and `/storage/*` answers 404.

**Failure mode if unenforced.** Without a signed read the View button can never open a private document; a long-lived or permanent URL is a standing bearer link to a farmer's certificate; signing whatever URL the certificate holds lets one farmer read another's (or an arbitrary) file through the platform; a dev route serving unsigned paths exposes every stored KYC document to anyone who can guess a key.

**Known limitations.** The admin certification views still show the stored `documentUrl` (not covered here). `GET /farmers/me/documents`' CERTIFICATE slot signs `farmer_documents.storage_key` as a key, but the certificate create path stores the full public URL there, so that slot's `readUrl` is malformed for app-created certificates; it should use `storageKeyFromUrl` plus the BR-142c ownership check (open item).

**Test contract.** (`apps/api/src/modules/certifications/certifications.test.ts`, `apps/api/src/storage/blobStorage.test.ts`, mobile `apps/mobile/src/roles/farmer/tests/certification_document.test.ts`)
- `BR-142a` The owner gets `{ readUrl, expiresAt }` only, with a signature and a ~15-minute expiry; the stored URL is never returned; a bare-key document is signed the same way.
- `BR-142b` Another farmer's, an unknown and a soft-deleted certificate, and one with no document, are 404 (unit and PostgreSQL).
- `BR-142c` An external URL, a non-storage path, a traversal and another user's upload planted on the certificate are 404 and never signed (unit and PostgreSQL, including a soft-deleted upload row).
- `BR-142d` `storageKeyFromUrl` accepts only this storage's own URL; a read URL verifies only for its exact key and unexpired expiry and secret; `GET /storage/*` serves the PUT bytes with the extension's type and `no-store` on a valid signature, and 404s the unsigned URL, a tampered or expired signature, another key and a missing file; unknown types are an `octet-stream` attachment.
- `BR-142e` Wiring: 401 without a token; 403 for every role without `certification.manage_own`; 422 on a malformed id.
- `BR-142f` (mobile) View fetches a fresh signed URL each time, shows a loading state, and on failure shows the shared error dialog without the URL; a 404 shows the "no document" dialog.

---

### BR-142 — A first sign-in by OTP leads to creating a password; afterwards password and OTP both sign in
| | |
|---|---|
| **Source** | Product decision, 2026-11-10 (owner): "A first-time user does not have a password. They log in with OTP, are then taken to Create password, and from then on may sign in with password or OTP. A returning user who already has a password and signs in with OTP is not asked again." Extends BR-32 (OTP), BR-81a / BR-112c (accounts created with no password) |
| **Status** | DERIVED (product decision); the scope questions in contradiction 36 are open |
| **Layer** | Server-side: `auth.service.ts` `buildMe` (`hasPassword`) and `setInitialPassword`, `POST /auth/me/set-password`. Client: `apps/mobile/src/roles/farmer/api/auth.ts` `resolveRouteAfterAuth`, `CreatePasswordScreen` |
| **Scope** | Track 1 |

**Rule.**
1. **Whether a password exists.** `GET /auth/me` (and the `PATCH /auth/me` answer, which is the same shape) carries `hasPassword: boolean`, true exactly when `users.password_hash` is not null. It is derived from the existing column; there is no new column and the hash itself never leaves the server.
2. **Setting the first password.** `POST /auth/me/set-password` `{ newPassword }` (permission `auth.password.change_own`, the caller's own account only, user id from the token) stores a bcrypt hash of `newPassword` only while the account has no password. If one is already set it is 409 `PASSWORD_ALREADY_SET` and nothing is written: changing a password still needs the current one (`/auth/me/change-password`) or an OTP reset (`/auth/reset-password`). The write is a single conditional `UPDATE ... WHERE password_hash IS NULL`, so two concurrent requests set it once and the loser gets the 409. The length policy is the one reset and change already use (10 to 128 characters, 422 otherwise). No session is revoked: the caller has just proved the mobile number by OTP and there was no earlier credential that could have leaked. One `audit_log` row (`auth.password.set_initial`, entity `user`, no password material) is written in the same transaction.
3. **Password login is unchanged.** `POST /auth/login` for an account with no password stays 401 `UNAUTHENTICATED` with the same detail as an unknown mobile or a wrong password, so the response never reveals that an account exists or has no password. The mobile Login screen shows, for every `UNAUTHENTICATED`, a message that also points to OTP sign-in.
4. **Client routing.** Whenever the mobile app resolves a signed-in account from `/auth/me` (after an OTP verify, on session restore from Splash, after a social login) and `hasPassword` is `false`, it opens Create Password before any role shell. The screen has no back or skip control; it starts a fresh back stack, so Android back leaves the app instead of reaching the shell, and the next cold start (Splash, same `/auth/me`) opens it again. When `hasPassword` is `true`, or absent (an older server), the account goes straight to its role route. After a successful set the app reloads `/auth/me` and continues through the normal role routing.
5. **Unknown number.** `POST /auth/otp/verify` for a mobile with no account answers `{ verified: true, mobile, purpose }` with no tokens (unchanged). The OTP screen shows that no account uses this number and does not call `/auth/me`; no account is created.
6. **Unknown number at send (owner decision 2026-12-11).** The login OTP send for farmer/admin tells the user to check the number; the customer OTP endpoint (BR-142.3/BR-153g) stays uniform. `POST /auth/otp/send` with `purpose: LOGIN` for a mobile with no account and no live farmer application is 404 `NOT_FOUND`, detail "Please check the mobile number. No TOHFA account was found for it.", before any challenge is created or SMS sent; a number with a live farmer application still gets its OTP; other purposes are unchanged. This deliberately differs from item 3 and BR-153g (no account-existence answer): the farmer/admin send now reveals whether a number is registered, accepted by the owner. `POST /auth/customer/otp/send` is not affected.

**Failure mode if unenforced.** An account created without a password (farmer onboarding, an admin-created Sub Warehouse Admin, an OAuth-created customer) can never use password sign-in unless the user discovers forgot-password; or a set-password endpoint without the "no password yet" check lets anyone holding a stolen access token replace the password without knowing the old one (account takeover).

**Test contract.** (`apps/api/src/modules/auth/auth.test.ts`, `apps/mobile/src/roles/farmer/tests/create_password_routing.test.ts`, `apps/mobile/src/roles/farmer/tests/create_password_flow.test.tsx`)
- `BR-142a` `GET /auth/me` carries `hasPassword: false` for an account whose `password_hash` is null and `true` otherwise, and never a `passwordHash` / `password_hash` field.
- `BR-142b` `setInitialPassword` on an account that already has a password is 409 `PASSWORD_ALREADY_SET`; nothing is hashed or written.
- `BR-142c` `POST /auth/me/set-password` on a no-password account returns 204, stores a bcrypt hash of `newPassword` (password login then succeeds), writes one `auth.password.set_initial` audit row without password material, and a second call is 409 `PASSWORD_ALREADY_SET` (real database).
- `BR-142d` A `newPassword` shorter than 10 characters is refused by the schema (422); the route requires authentication (401 without a token).
- `BR-142e` Client: `resolveRouteAfterAuth` sends `hasPassword: false` to `CreatePassword` for every role, and `true` or absent to the role's own route.
- `BR-142f` Client: Create Password sends the password once, then reloads `/auth/me` and navigates to the role route; mismatched entries send nothing; the screen renders no back control.
- `BR-142g` Client: an OTP verify that returns no tokens shows the no-account message and never calls `/auth/me`.
- `BR-142h` Client: a password login refused with `UNAUTHENTICATED` shows the message that points to OTP sign-in.
- `BR-142i` `sendOtp` with `purpose: LOGIN` for an unknown mobile (no account, no live farmer application) is 404 `NOT_FOUND` with the item 6 detail and creates no challenge; a live farmer application is still sent an OTP; `REGISTRATION` is unaffected.

---

### BR-150 — Customer-to-customer wallet transfers are enabled, capped, idempotent, audited and double-entry
| | |
|---|---|
| **Source** | `apps/mobile/src/roles/customer/screens/CustomerSendMoneyScreen.tsx` (Send Money UI; the Figma screens show Send Money in the customer app only); no requirement text. Enabled 2026-11-17 by product-owner decision. Peer-to-peer movement of stored value still raises anti-money-laundering / KYC questions (see **Open**) |
| **Status** | DERIVED, ENABLED: `system_config.wallet_transfer.enabled = true` since migration 0150 (kept as an ops kill switch); limits are implementer defaults pending client confirmation |
| **Layer** | Server-side: `wallet-transfers.service.ts` / `.repo.ts` / `.routes.ts`, `walletService.move`, `writeAuditLog`; tables `wallet_transactions` (types `TRANSFER_OUT`, `TRANSFER_IN`, 0110), `wallet_transfers` (append-only, 0111), `system_config` + `WALLET_DEBITED` template (0150); permissions `wallet.transfer.send` (CUSTOMER own), `wallet.transfer.view` (SUPER_ADMIN / TOHFA_ADMIN all) |
| **Scope** | Track 1 |

**Rule.**
1. **Flag.** Unless `wallet_transfer.enabled` is the JSON boolean `true`, lookup and send are 403 `WALLET_TRANSFER_DISABLED` and nothing moves (`BR-150a`). 0150 sets it to `true`; ops may set it back to `false` at any time without a deploy.
2. **Double entry.** A transfer writes, in ONE transaction, exactly one `TRANSFER_OUT` DEBIT on the sender's wallet, one `TRANSFER_IN` CREDIT on the recipient's wallet (created on demand) and one `wallet_transfers` row referencing both; balances change only through the ledger triggers (BR-36, `BR-150b`). Overdraft is 402 `WALLET_INSUFFICIENT` with nothing written (`BR-150c`).
3. **Idempotency.** `Idempotency-Key` is required (422 without); it is claimed first in the same transaction; a replay returns the original 201 and moves nothing; the key with a different body is 409 `IDEMPOTENCY_KEY_REUSED` (`BR-150d`).
4. **Limits** (`system_config`; money strings unless noted; defaults in brackets): amount >= `wallet_transfer.min_amount` [10.00] and <= `wallet_transfer.max_per_txn` [2000.00]; since 00:00 Asia/Kolkata the sender's total sent plus this amount <= `wallet_transfer.max_daily` [5000.00] and the number of transfers including this one <= `wallet_transfer.max_daily_count` [10, JSON number]; since the 1st of the Asia/Kolkata month the total sent plus this amount <= `wallet_transfer.max_per_month` [20000.00]. Otherwise 422 `WALLET_TRANSFER_LIMIT_EXCEEDED`. Both wallets are row-locked (in id order) before the sums are read, so concurrent sends can neither overdraw nor both slip under a cap. Missing or malformed limits are 500 `INTERNAL` (fail closed) (`BR-150e`).
5. **Recipient.** Exact E.164 mobile of an ACTIVE, non-deleted customer whose wallet (if any) is ACTIVE; own number is 422 `WALLET_TRANSFER_SELF`; an unknown, DISABLED, deleted or frozen/closed-wallet recipient is the same 404 (`BR-150f`).
6. **Lookup privacy.** Lookup returns only a masked name and mobile, never an id. It is rate limited per customer (`wallet_transfer.lookup_per_hour` [10]) and per client IP (`wallet_transfer.lookup_ip_per_hour` [30]) on a sliding hour (429 `RATE_LIMITED` + `Retry-After`; fails open if Redis is down, like the auth limiter), every "not eligible" reason gets the identical 404 body, and every lookup is padded to the same minimum latency (`BR-150g`).
7. **Notification.** After commit (never on replay, best effort) `wallet.credited` is published for the recipient and `wallet.debited` (in-app template `WALLET_DEBITED`) for the sender, each with their new balance (`BR-150h`).
8. **History.** `GET /wallets/me/transfers` (`wallet.own.view`) lists SENT and RECEIVED transfers with a masked counterparty (`BR-150i`).
9. **Sender eligibility.** The sender's user must be ACTIVE (a customer becomes ACTIVE only by verifying the mobile OTP) and not deleted, the customer not deleted, and the wallet ACTIVE; otherwise lookup and send are 403 `FORBIDDEN` (`BR-150j`).
10. **Note.** Optional, at most 100 characters, plain text: control, zero-width and bidi-override characters and `<` `>` are removed, whitespace collapsed; blank after that means no note (`BR-150k`).
11. **Admin oversight.** `GET /admin/wallet-transfers` (`wallet.transfer.view`) lists every transfer unmasked, filterable by customer (either side), Asia/Kolkata date range and amount range (`BR-150l`). Flag/hold/reverse is NOT implemented.
12. **Audit.** Every transfer writes one `audit_log` row (`wallet.transfer.send`, entity `wallet_transfer`) in the same transaction; a rolled-back transfer leaves none (`BR-150m`).

**Failure mode if unenforced.** Stored value moves between strangers without KYC limits (mule accounts); a retry double-sends; a one-legged transfer creates or destroys money; lookup becomes a directory of customers' names.

**Open (client sign-off) — TODO.** KYC tier required to send/receive (today: any ACTIVE OTP-verified customer) and AML policy (reporting thresholds, monitoring, PPI regulatory classification) are to be decided by the client; final limit values; admin flag/hold/reverse and the dispute process (out of scope, read-only admin list only); whether farmers may receive.

**Test contract.** (`apps/api/src/modules/wallet-transfers/wallet-transfers.test.ts`, HTTP: `wallet-transfers.e2e.test.ts`)
- `BR-150a` Flag false/missing/"true" -> 403 for lookup and send, no ledger row; 0150 leaves it `true`; switching it off stops sends.
- `BR-150b` One TRANSFER_OUT + one TRANSFER_IN + one transfer record; balances follow; both wallets locked.
- `BR-150c` Overdraft -> 402, nothing recorded, audited or announced.
- `BR-150d` Replay moves once and returns the same body; changed body 409; missing key 422.
- `BR-150e` 9.99 and 2000.01 refused; daily and monthly totals exactly at the max allowed, one paisa over refused; the (max_daily_count+1)th transfer refused; malformed config INTERNAL; two parallel sends cannot overdraw (real DB).
- `BR-150f` Self 422, unknown 404, disabled/deleted/frozen recipient identical 404. `BR-150g` Lookup masked only; latency floor; 11th lookup per customer and per-IP cap 429. `BR-150h` Both events after commit with each party's balance; a failing publish never fails the transfer. `BR-150i` History direction and masking; bad cursor 422.
- `BR-150j` PENDING/DISABLED/deleted sender or FROZEN/CLOSED wallet 403. `BR-150k` Note sanitised, 101 chars refused. `BR-150l` Admin list unmasked, filters, paging; customer 403. `BR-150m` One audit row per transfer.

---

### BR-151 — Search history is per-customer and capped; trending is k-anonymous
| | |
|---|---|
| **Source** | `apps/mobile/src/roles/customer/screens/SearchScreen.tsx` ("Recent searches", "Trending Produce"); spec gap 2026-11-16, no requirement text |
| **Status** | DERIVED (product decision pending): cap 10, k = 3, window 7 days are implementer defaults seeded in `system_config` (0113) |
| **Layer** | Server-side: `catalog-search.service.ts`, `catalog-search.repo.ts`; table `customer_recent_searches` (0112); `system_config` keys `catalog.recent_searches_max`, `catalog.trending_min_searchers`, `catalog.trending_window_days` |
| **Scope** | Track 1 |

**Rule.**
1. **Recent searches** (`GET/POST/DELETE /catalog/search/recent`, permission `catalog.search_history.manage`, CUSTOMER own) are keyed by the token's customer id only. A query is stored once per customer by its normalized form (trimmed, lower-cased, whitespace collapsed); re-searching moves it to the top. After every insert the customer's rows beyond `catalog.recent_searches_max` (oldest first) are deleted (`BR-151a`). Reads by an actor without a customer profile are empty; writes are 403 (`BR-151c`).
2. **Trending** (`GET /catalog/search/trending`, public) returns only normalized queries searched by at least `catalog.trending_min_searchers` DISTINCT customers in the last `catalog.trending_window_days` days, plus the most ordered (by kg, cancelled and unpaid orders excluded) currently sellable products in that window. No customer id, order id or per-customer figure is returned (`BR-151b`).
3. **Config** values must be positive integers; a missing or malformed value is 500 `INTERNAL` (fail closed), never a literal fallback (`BR-151d`).
4. **Suggestions** (`GET /catalog/search/suggestions`, public) are `{type, id, name}` only, from sellable products (one per product) and active categories; farm-anonymous (BR-16, `BR-151e`).

**Failure mode if unenforced.** One customer's private search text ("diabetic", a name) is broadcast as "trending" to everyone; history grows without bound; a suggestion serializer leaks farm identity.

**Test contract.** (`apps/api/src/modules/catalog-search/catalog-search.test.ts`)
- `BR-151a` Same query in any case/spacing keeps one entry moved to the top; the list is capped and the oldest pruned.
- `BR-151b` A query searched by fewer than K distinct customers never trends; trending products are sellable and farm-anonymous.
- `BR-151c` Recent searches are per customer; non-customer reads are empty, writes 403; DELETE with `q` removes one, without clears only the caller.
- `BR-151d` Missing or invalid config (null, "10", 0, -1, 2.5, true) is `INTERNAL`.
- `BR-151e` Suggestions are names only, deduped per product, allow-listed, limited.

---

### BR-152 — Home banners and curated sections are admin-managed, time-windowed, audit-logged and farm-anonymous
| | |
|---|---|
| **Source** | `apps/mobile/src/roles/customer/screens/HomeScreen.tsx` (hero banner, curated rails), `apps/mobile/src/roles/customer/api/catalog.ts` (`heroBanners`); spec gap 2026-11-16 |
| **Status** | DERIVED (product decision pending): who manages content (SA/TA) is UNCONFIRMED |
| **Layer** | Server-side: `home-content.service.ts` / `.repo.ts`, `catalog.service.ts` `getCatalogHome`; tables `home_banners` (0114), `home_sections` (0115); permission `catalog.home_content.manage` |
| **Scope** | Track 1 |

**Rule.**
1. `/admin/banners` and `/admin/home-sections` (list, create, read, patch, delete) require `catalog.home_content.manage`. Every create, update and (soft) delete writes one `audit_log` row (`catalog.banner.*`, `catalog.home_section.*`) in the same transaction as the write (`BR-152a`).
2. Targets must match the type: banner `NONE | CATEGORY | PRODUCT | URL` with exactly the matching target field; section `CATEGORY` (existing category) or `PRODUCTS` (1-50 existing product ids, deduplicated, order kept). `endsAt` must be after `startsAt`. Violations are 422 `VALIDATION_FAILED` and write nothing (`BR-152b`).
3. An item is live when `isActive`, not deleted and `startsAt <= now < endsAt` (open ends allowed). Admin reads show a computed `status` (ACTIVE / SCHEDULED / EXPIRED / INACTIVE). `GET /catalog/home` returns live banners in `sortOrder` as `heroBanners` (deeplink `/categories/{id}`, `/products/{id}`, the URL, or null) and the same list in the original `banners` shape (`BR-152c`).
4. When no admin banner is live, `banners`/`heroBanners` keep the pre-existing static placeholders, so the home payload never loses its hero (`BR-152d`).
5. Section items are resolved at read time through the BR-16 allow-list serializer: a category rail shows that category's sellable products, a product rail its sellable products in order; both capped at `maxItems`; unsellable products drop out and empty rails are omitted (`BR-152e`).

**Failure mode if unenforced.** A banner deep-links to a deleted category; expired promotions keep showing; a marketing edit has no audit trail; a curated rail leaks farm identity through a different serializer.

**Test contract.** (`apps/api/src/modules/home-content/home-content.test.ts`)
- `BR-152a` Create, update and delete each write one audit row on the write's own transaction; unknown/deleted id is 404.
- `BR-152b` Missing/unknown target, wrong-type target, and an inverted window are 422 with nothing written.
- `BR-152c` Status reflects window and flag; only live banners reach the home, in order, with derived deeplinks.
- `BR-152d` With no live banner the static banners are returned and `sections` is empty.
- `BR-152e` Section items carry no farm-identity key, keep order, are capped, skip unsellable, and empty rails are omitted.

---

### BR-153 — Customers sign in (and sign up) with mobile + OTP; no password required
| | |
|---|---|
| **Source** | Product decision, 2026-11-17 (owner-approved customer passwordless login). Extends BR-32 (OTP), BR-142 (accounts with no password) |
| **Status** | DERIVED (product decision) |
| **Layer** | Server-side: `apps/api/src/modules/auth/customerOtp.service.ts`, `customerOtp.repo.ts`; routes `POST /auth/customer/otp/send`, `POST /auth/customer/otp/verify` (public, `authRateLimit`) |
| **Scope** | Track 1 |

**Rule.**
1. **Send.** `POST /auth/customer/otp/send { mobile }` issues a `LOGIN` OTP with the BR-32 rules (6 digits, 60 s resend → 429 `OTP_RESEND_TOO_SOON`, 3 attempts). The body is built only from the challenge, so it is identical for a registered, an unregistered and a non-customer number: it never reveals whether an account exists (`BR-153g`).
2. **Verify.** `POST /auth/customer/otp/verify { mobile, challengeId, otp, preferredLocale?, deviceInfo? }` refuses a challenge for another mobile or purpose as 400 `OTP_INVALID` (`BR-153h`), applies BR-32 (wrong code 401 `OTP_INVALID`, third failure 429 `OTP_LOCKED`, correct code afterwards still locked, `BR-153d`), then claims the challenge with a single conditional `UPDATE ... WHERE consumed_at IS NULL`.
3. **Outcome.** An existing CUSTOMER account is signed in (`isNewUser: false`, `BR-153b`). An unknown number gets, in one transaction, a CUSTOMER `users` row with **no password** and status ACTIVE, the CUSTOMER role, a `customers` row, a wallet and an `auth.customer.otp_register` audit row, and is signed in (`isNewUser: true`, `BR-153a`). An account that holds the CUSTOMER role together with other roles of its BR-135 group (FARMER, FARMER_ADMIN) is a customer too and is signed in as one: the token carries CUSTOMER alone and no `farmerId`, so this customer entry never opens the farmer side (amended 2026-11-24: a FARMER + CUSTOMER account, which BR-135 allows, could not use the customer entry at all). A number whose account does not hold CUSTOMER (a CUSTOMER `user_type` with no role rows still counts as holding it), or holds it beside a role outside its BR-135 group, is 403 `FORBIDDEN` with a generic detail that names no role; it is never signed in, converted or given a customer row (`BR-153c`). A DISABLED customer is 403 (`BR-153i`).
4. **Session.** Tokens are minted exactly as `POST /auth/otp/verify` does (sessions row, hashed refresh token, refresh rotation via `/auth/refresh`). The body is `{ accessToken, refreshToken, tokenType, expiresIn, user, isNewUser }`.
5. **No duplicates.** A replayed verify is 400 `OTP_INVALID` (already consumed). Two concurrent first sign-ins for one number are serialised by the partial UNIQUE index on `users.mobile`: the loser's transaction rolls back and it signs in to the winner's account (`BR-153f`).
6. **Passwords stay optional.** Existing password login, `/auth/register/customer` and `/auth/otp/*` are unchanged. A customer without a password gets the same 401 from `/auth/login` as a wrong password (BR-142.3, no enumeration; the detail tells the user that an account without a password signs in with OTP) and may add one with `POST /auth/me/set-password`.

**Failure mode if unenforced.** The send response becomes an oracle for registered numbers; a farmer's or admin's number is silently turned into (or logged in as) a customer; a replayed OTP creates two accounts or two sessions.

**Test contract.** (`apps/api/src/modules/auth/customerOtp.test.ts`)
- `BR-153a` Unknown number → new ACTIVE customer, no password, customers row + wallet, session + refresh token.
- `BR-153b` Existing customer → signed in, nothing created.
- `BR-153c` FARMER / ADMIN user type without the CUSTOMER role, a FARMER role without CUSTOMER, or CUSTOMER beside a staff admin role → generic 403, no session, nothing created. `BR-135/BR-153c` FARMER + CUSTOMER (either user type) and FARMER_ADMIN + CUSTOMER → signed in, token roles exactly `[CUSTOMER]`, no `farmerId`.
- `BR-153d` Three wrong OTPs lock; the correct OTP is then 429 `OTP_LOCKED`.
- `BR-153e` Resend inside 60 s → 429 `OTP_RESEND_TOO_SOON`; after 60 s accepted.
- `BR-153f` Replay → 400, one account and one session; a lost UNIQUE(mobile) race signs in to the winner.
- `BR-153g` Send response keys identical for registered, unregistered and farmer numbers.
- `BR-153h` Challenge for another mobile or purpose → 400. `BR-153i` Disabled customer → 403.

---

### BR-155 — A customer files and reads returns only for their own handed-over orders
| | |
|---|---|
| **Source** | Derived rule (added 2026-11-16): customer app "Return / report an issue"; extends BR-61 and BR-36; `docs/rbac.json` `rma.request.create_own`, `rma.request.view_own` (new spec-gap codes, CUSTOMER `own` only) |
| **Status** | DERIVED (spec gap: `rma.request.process` grants CUSTOMER none, yet customers must raise returns) |
| **Layer** | `returnRequests` service; `POST /orders/{orderId}/returns` gated by `requireAnyPermission([rma.request.process, rma.request.create_own])`; `GET /returns/me[/{id}]` on `rma.request.view_own` |
| **Scope** | Track 1 |

**Rule.** Staff keep filing and processing returns under `rma.request.process`. A customer files under `rma.request.create_own`: only against an order whose `customer_id` is theirs (another customer's or an unknown order is the same 404), only when the order is `DELIVERED` or `PICKED_UP` (else 409 `INVALID_STATE_TRANSITION`). For every caller an order item may appear once per request, and the requested quantity may not exceed the ordered quantity minus the quantity already on returns that were not `REJECTED`, compared in integer grams (422). The return, its items, its first status-history row and the audit row (`rma.request.create_own`) are one transaction. The customer response is an allow-list: id, orderId, status, reason, note, timestamps and per item id, orderItemId, requestedQty, acceptedQty; no warehouse, customer id, inspection condition/damaged quantity, actor or farm data (BR-16). The rest of the lifecycle stays BR-61.

**Test contract.** `apps/api/src/modules/returnRequests/returnRequests.customer.test.ts`
- `BR-155a` own DELIVERED / PICKED_UP order -> PENDING return, audited in the transaction.
- `BR-155b` another customer's order, an unknown order, or a scope without a customer id -> 404.
- `BR-155c` any other order status -> 409 and nothing written.
- `BR-155d` foreign or duplicated order item -> 422. `BR-155e` over the remaining quantity -> 422; exactly the remainder is accepted.
- `BR-155f`/`g`/`h` allow-list on create, list and detail; another customer's return is 404. `BR-155i` route gate: CUSTOMER admitted under create_own, staff under process, FARMER 403.

---

### BR-160 — A customer's profile, addresses and account are their own; deletion anonymises, never erases ledgers
| | |
|---|---|
| **Source** | Derived rule (added 2026-11-16): customer app profile, address book and delete-account screens; owner decision 2026-11-16 (pickup AND home delivery). `docs/rbac.json` `customer.profile.edit`, `customer.gst_details.manage` (existing) and `customer.address.manage_own`, `customer.account.delete_own` (new spec-gap codes, CUSTOMER `own` only); migration 0090 |
| **Status** | DERIVED (UNCONFIRMED implementer defaults: age 13-120, 20 harvest preferences, `email_otp_ttl_minutes` = 10, deletion refused while money or an open order remains) |
| **Layer** | `customer-profile` and `customer-addresses` services, mounted at `/customers/me` and `/customers/me/addresses` |
| **Scope** | Track 1 |

**Rule.** Every read and write is keyed on the resolved scope's customer id; a scope without one, another customer's or a deleted address is 404, never 403 (BR-36). Addresses: soft delete; the first address becomes the default; exactly one live default per customer, changed in one transaction that clears the old one first and keeps `customers.default_address_id` in step; deleting the default leaves none. Profile: name, age, gender, harvest preferences and photo key are editable; email changes only after verifying a code sent to the new address (stored hashed, expiry `email_otp_ttl_minutes`, lock after `otp_max_attempts` wrong tries, length `otp_length`; an email held by another live user is 409; no email provider exists yet, so the send is 501 in production). GST details (`customer.gst_details.manage`) are validated (GSTIN format; business name for B2B/HORECA), un-verify a changed GSTIN and are audited. Delete account (`customer.account.delete_own`) is refused with 409 while the wallet balance is non-zero or an order is still open; otherwise users/customers PII is blanked (mobile replaced by an unassignable `+999…` placeholder), addresses are blanked and soft-deleted, sessions revoked, and an audit row without PII is written, all in one transaction. Orders, wallet transactions, status history and the audit log are untouched (CLAUDE.md 2.3).

**Test contract.** `customer-addresses.test.ts`, `customer-profile.test.ts`: one default; cross-customer 404 on every address operation; soft delete clears the default; email set only after the OTP verifies; wrong codes lock; GST validated and audited; deletion refused with money or an open order; deletion anonymises and audits.

---

### BR-161 — Checkout offers pickup and home delivery; totals are integer paise with GST from system_config
| | |
|---|---|
| **Source** | Owner decision 2026-11-16 (pickup AND home delivery; payment stays wallet-only, BR-17); amends BR-21; applies BR-98's GST formula to online orders |
| **Status** | DERIVED |
| **Layer** | `orders` service checkout; `system_config.home_delivery_enabled` (migration 0090, default true), `delivery_fee`, `free_delivery_threshold`, `retail_gst_rate_percent` |
| **Scope** | Track 1 |

**Rule.** `PICKUP`/`WAREHOUSE_PICKUP` and `HOME_DELIVERY`/`DELIVERY` are client aliases of the `fulfilment_type` values `PICKUP` and `DELIVERY`; responses carry the stored value. A delivery order needs `home_delivery_enabled` (else 501), the caller's own live address (else 404), a date of today or later in Asia/Kolkata and a slot (422), and a slot row that is active and not full (409; a date/slot with no slot row is not capacity-limited). A pickup order stores no address, date or slot. Totals in integer paise: subtotal = sum of cart lines; delivery fee only for delivery below the free threshold; GST = round_half_up(subtotal x rate% / 100) once per order (BR-98; missing/invalid rate falls back to 0 and logs, BR-98i); discount 0; total = subtotal + fee + GST. The wallet comparison and shortfall use the Money helpers, never `Number()`.

**Test contract.** `orders.pricing.test.ts` (`BR-98a`/`b`/`c`/`d`, fee threshold, aliases, Kolkata date); `orders.test.ts` `BR-21a` (delivery checkout with own address, fee, slot booking).

---

### BR-162 — Reorder rebuilds the cart from an own past order, subject to today's availability
| | |
|---|---|
| **Source** | Requirements FR-C05 (reorder); `docs/rbac.json` `order.reorder_own` |
| **Status** | DERIVED |
| **Layer** | `POST /orders/{id}/reorder`, orders service via the cart service |

**Rule.** Only the caller's own order (else 404). Each past line is added to the active cart at that order's warehouse and today's retail price through the normal cart path (BR-22 lock, BR-12 ONLINE bucket). A line refused as out of stock, over the online allocation or no longer priced is reported in `unavailable` (`OUT_OF_STOCK`, `INSUFFICIENT_ALLOCATION`, `DELISTED`) and the rest still succeed; any other failure propagates. The `Idempotency-Key` is required; the operation is idempotent by state: only the quantity the cart is missing is added, so a replay never doubles a reservation.

**Test contract.** `orders.reorder.test.ts`.

---

### BR-163 — Customers are notified of order confirmation, dispatch, handover and wallet credits, after commit
| | |
|---|---|
| **Source** | Derived rule (added 2026-11-16); `apps/api/src/events/bus.ts`, notification templates `ORDER_CONFIRMED`, `ORDER_DISPATCHED`, `ORDER_DELIVERED`, `WALLET_CREDITED` |
| **Status** | DERIVED |
| **Layer** | orders checkout, fulfilment dispatch / verify-otp, top-up (cash, Razorpay webhook, reconciliation) |

**Rule.** `order.confirmed` (checkout), `order.dispatched` (dispatch of a DELIVERY order; a pickup order made READY_FOR_PICKUP publishes nothing), `order.delivered` (OTP-verified handover, DELIVERED or PICKED_UP) and `wallet.credited` (cash top-up, digital top-up capture) are published to the customer's user AFTER the transaction commits, never on an idempotent replay. Publishing is best-effort: a lookup or subscriber failure is logged and never fails or rolls back the business action. The notifications service maps each to in-app, push and (for confirmed / credited) SMS.

**Test contract.** `orders.events.test.ts`.

---

### BR-170 — Pickup points are public, allow-listed, and never expose internal warehouse fields
| | |
|---|---|
| **Source** | Derived rule (added 2026-11-17, Figma audit of the customer app); BR-23 (four fixed sites); `docs/openapi.yaml` `/pickup-points` |
| **Status** | DERIVED (UNCONFIRMED implementer default: open-now is evaluated in Asia/Kolkata; a warehouse with no valid weekly hours is reported closed) |
| **Layer** | `apps/api/src/modules/pickup-points/`, migration `0130` (`warehouses.is_public`, `warehouses.public_phone`) |
| **Scope** | Track 1 |

**Rule.** `GET /pickup-points` is public (no auth, like the catalog) and lists warehouses where `is_public AND is_active AND deleted_at IS NULL`. The response is an allow-list: `id, name, address, phone, openingHours, isOpenNow, lat, lng` and, only when `lat`+`lng` are sent, `distanceKm` and `isNearest` (exactly one nearest; sorted nearest first). `phone` is `public_phone`, never `contact_phone`; capacity, code, type, pincode and every other column are never selected.

**Test contract.** `pickup-points.test.ts`: allow-list only (planted internal columns never appear), IST open/closed, malformed hours closed, nearest and sort, lat/lng pairing.

---

### BR-171 — Serviceability is answered from served pincodes and a configured pickup radius; area requests are idempotent and rate limited
| | |
|---|---|
| **Source** | Derived rule (added 2026-11-17, Figma audit of the customer app); BR-161 (delivery); `docs/openapi.yaml` `/serviceability`, `/service-area-requests`, `/admin/service-area-requests` |
| **Status** | DERIVED (UNCONFIRMED implementer defaults: `serviceability.pickup_radius_km` = 60, `serviceability.area_request_rate_per_hour` = 5; the served-pincode seed is the four pickup-point pincodes with delivery) |
| **Layer** | `apps/api/src/modules/serviceability/`, migration `0131`, permission `service_area.request.view` (SUPER_ADMIN, TOHFA_ADMIN) |
| **Scope** | Track 1 |

**Rule.** A pincode is serviceable only if it is an active `served_pincodes` row; a lat/lng only if the nearest public pickup point is within the configured radius (missing config fails closed with `INTERNAL`). `deliveryAvailable` is true only for a served pincode that offers delivery. `POST /service-area-requests` is public (a token adds the customer id), rate limited per IP (fails open if Redis is down), and idempotent per requester (customer id, else contact, else IP) and normalised area+locality+city: a repeat returns the original row with 200. The public response never echoes contact or customer id; the admin read does.

**Test contract.** `serviceability.test.ts`, `rbac.test.ts` rows for `service_area.request.view`.

---

### BR-172 — Legal content is versioned, publicly readable, and published only by SA/TA with an audit row
| | |
|---|---|
| **Source** | Derived rule (added 2026-11-17, Figma audit of the customer app); `docs/launch/privacy-policy.md`; `docs/openapi.yaml` `/legal/*`, `/admin/legal/{slug}` |
| **Status** | DERIVED. The seeded TERMS text is a PLACEHOLDER; the client must supply the real terms |
| **Layer** | `apps/api/src/modules/legal-content/`, migration `0132`, permission `legal.content.manage` (SUPER_ADMIN, TOHFA_ADMIN) |
| **Scope** | Track 1 |

**Rule.** `GET /legal/privacy-policy` and `/legal/terms` are public and return the highest version for the language (default `en`). `PUT /admin/legal/{slug}` appends version n+1 in one transaction with one `legal.content.manage` audit row; earlier versions are never edited; identical text writes nothing. Concurrent publishes are serialised by an advisory lock.

**Test contract.** `legal-content.test.ts`, `rbac.test.ts` rows for `legal.content.manage`.

---

### BR-180 — Customer addresses carry landmark, contact phone and an optional nearest pickup point; labels are HOME / OFFICE / OTHER

| | |
|---|---|
| **Source** | Derived rule (Figma audit, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | customer-addresses schema, service, migration 0140 |

**Rule.** `landmark` (max 200), `contactPhone` (10-15 digits, optional +) and `nearestPickupPointId` are optional. A pickup point must be an active, non-deleted warehouse, otherwise 422 `VALIDATION_FAILED`. Labels are HOME, OFFICE, OTHER; the legacy `WORK` is accepted on input and stored/returned as OFFICE (migration 0140 rewrites existing WORK rows).

**Test contract.** `customer-addresses.test.ts` (BR-180 cases).

---

### BR-181 — Product display metadata is admin-managed, display-only and farm-anonymous

| | |
|---|---|
| **Source** | Derived rule (Figma audit, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | catalog serializer, crop_master (0141), admin crop PATCH |

**Rule.** `crop_master` carries nullable tasteNotes, harvestSeason, originRegion (a generic region such as Nilgiris, never a farm, farmer or village: BR-16), farmingType (ORGANIC/NATURAL/CONVENTIONAL), packSize + packUnit (KG/G/PIECE/BUNCH/DOZEN/PACK, set together, sales-unit label only: `unit` stays kg and orders stay in kg), compareAtPrice (MRP per kg) and the flags isComingSoon, comingTomorrow, isUnsalable; shelfLifeDays already existed. `discountPercent = floor((MRP - price) * 100 / MRP)` computed in integer paise, null unless MRP > price; it is display only and the order discount stays 0. ratingAverage / ratingCount aggregate `order_review_items` per product; farm ratings are untouched (BR-06). `sort=just_arrived` orders by most recently allocated to ONLINE. Set through the existing admin crop PATCH (`admin.crop_taxonomy.manage`, audited). The Product serializer stays a positive allow-list.

**Test contract.** `catalog.test.ts` (BR-181 cases, BR-16b key list).

---

### BR-182 — Orders show a payment method label and a human pickup code; the handover OTP is unchanged

| | |
|---|---|
| **Source** | Derived rule (Figma audit, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | orders service (orders.display.ts) |

**Rule.** Order detail/checkout responses carry `paymentMethod`, `paymentMethodLabel` (e.g. Wallet) and, for PICKUP orders, `pickupCode` = `PICKUP-` + the last four digits of the order-number sequence (null for DELIVERY). The code is a quotable reference, not a secret and not the handover OTP (BR-20: hashed, shown once, verified by staff). Order share links are out of scope.

**Test contract.** `orders.display.test.ts`; detail assertion in `orders.test.ts`.

---

### BR-183 — Wallet ledger filters and top-up receipts are own-only

| | |
|---|---|
| **Source** | Derived rule (Figma audit, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | wallet schema, topup receipt endpoint |

**Rule.** `GET /v1/wallets/me/transactions` filters by `type`, `from`/`to` (date-time or a bare UTC date covering the whole day, `to` inclusive) and `status` (only COMPLETED exists: BR-129). `GET /v1/wallets/me/topups/{topupId}` returns the caller's own top-up with status, amount, and once SUCCESS the ledger `transactionId` and `balanceAfter` (null before); an unknown or foreign id is 404 (BR-36). Cash top-up responses already return the ledger row (id, balanceAfter, status).

**Test contract.** `wallet.filters.test.ts`, `topup.receipt.test.ts`.

### BR-184 — Customer email OTP is delivered by a vendor-neutral email sender, rate-limited and never logged in clear

| | |
|---|---|
| **Source** | Derived rule (BR-160 follow-up, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/email/`, customer-profile service, config |

**Rule.** `POST /v1/customers/me/email/otp` sends the code through an `EmailSender` selected by `EMAIL_TRANSPORT` (`smtp` via nodemailer | `sendgrid` via the v3 Mail Send HTTP API | `log` | `disabled`; `EMAIL_PROVIDER` is an alias, `EMAIL_TRANSPORT` wins if both are set). `log` is the dev/test default and prints the message with the code redacted; `smtp` needs `SMTP_HOST` and `EMAIL_FROM`; `sendgrid` needs `SENDGRID_API_KEY` and `SENDGRID_FROM_EMAIL` (or `EMAIL_FROM`), uses a 10s timeout, and never puts the key, recipient or code in an error; production refuses to start unless the transport is `smtp` or `sendgrid`. If the transport is `disabled` the endpoint is 503 `EMAIL_NOT_CONFIGURED` (no rate budget spent); a transport failure is 502 `EMAIL_DELIVERY_FAILED` (vendor error never forwarded). Only the SHA-256 of the code is stored and compared in constant time. A new code may be requested after `OTP_RESEND_SECONDS` (429 `OTP_RESEND_TOO_SOON`) and at most `EMAIL_OTP_MAX_SENDS_PER_HOUR` (default 3) times per customer per hour (429 `RATE_LIMITED`). Verification locks after `system_config.otp_max_attempts` wrong codes (BR-160, BR-32a). The email carries TOHFA branding, the code, the `email_otp_ttl_minutes` expiry and an "ignore if not you" note, never farm information. The notifications EMAIL channel is dispatched per BR-186.

**Test contract.** `email/email.test.ts` (smtp + sendgrid transports with mocked fetch, config selection/validation), `customer-profile.test.ts` (BR-184 cases).

---

### BR-185 — Authorised admins manage public pickup-point details; a public point must have a public phone

| | |
|---|---|
| **Source** | Derived rule (added 2026-11-17, customers need real pickup-point data); BR-170; BR-23; `docs/openapi.yaml` `/admin/pickup-points` |
| **Status** | DERIVED (UNCONFIRMED implementer defaults: Main Warehouse Admin is limited to their own warehouse here, unlike `warehouse.own.view`; a public point must carry a non-empty `publicPhone`; India-only normalisation for +91 numbers) |
| **Layer** | `apps/api/src/modules/pickup-points/pickup-points.admin.*`, permission `pickup_point.manage` (SUPER_ADMIN, TOHFA_ADMIN all; MAIN_WH_ADMIN, SUB_WH_ADMIN own); no migration (uses `0130` columns) |
| **Scope** | Track 1 |

**Rule.** `GET /admin/pickup-points` lists every non-deleted warehouse in the actor's scope (public or not) with `id, name, address, publicPhone, isPublic, isActive, openingHours`. `PATCH /admin/pickup-points/{warehouseId}` accepts any of `publicPhone`, `isPublic`, `openingHours` (strict body, at least one field). `publicPhone` is an Indian mobile or landline (spaces, dashes, `+91`/`91`/`0` prefixes accepted) normalised to E.164, or an already-E.164 foreign number; `null` clears it. `openingHours` has the same shape the public endpoint parses (`mon`..`sun`, each `{closed:true}` or `{closed:false, open, close}`) but writes require zero-padded 24h `HH:MM` and `open < close`, so `isOpenNow` (string comparison in Asia/Kolkata) stays correct; `null` clears it (the point then reads closed). A point cannot be (or stay) `isPublic` with a null/empty `publicPhone` (422 `VALIDATION_FAILED`, checked against the resulting state). A warehouse outside the actor's scope, or unknown, is 404. The change and one `pickup_point.manage` audit row (before/after hold only `publicPhone, isPublic, openingHours`; `changedFields`) share one transaction. `contact_phone`, capacity and code are never read or written. `GET /pickup-points` (BR-170) is unchanged: same allow-list, `phone` now returns the stored `publicPhone`.

**Test contract.** `pickup-points.admin.test.ts`: phone normalisation, body strictness and hours order, hours accepted by the admin schema are consumed by `isOpenNow`, scoped list, cross-scope 404 without audit, public-needs-phone, audit image; `rbac.test.ts` rows for `pickup_point.manage`.

---

### BR-186 — Notification EMAIL channel is a generic, transactional-first dispatch to the verified email only

| | |
|---|---|
| **Source** | Derived rule (BR-52, BR-65, BR-184 follow-up, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `notifications.service` (`EVENT_EMAIL_MAP`), `notifications/email/email.dispatch.ts`, `jobs/worker.ts` |

**Rule.** Events in `EVENT_EMAIL_MAP` (order.*, wallet.*, counter_offer.*, payout.released, farmer.application.*) create an EMAIL notification row (`QUEUED`) and a `notification-dispatch` job. Customer order/wallet events are transactional and always emailed; the others honour the BR-52 category opt-out like push (no per-channel EMAIL preference exists yet). The job sends only to a verified email (`customers.email_verified_at`); otherwise the row is closed `DELIVERED` with `error='skipped: no verified email'` and the job succeeds. An unconfigured transport is likewise recorded `skipped` (no retry storm). The email is the in-app title/body in a TOHFA-branded, HTML-escaped template: no farm identity, no OTP. Idempotent: only `QUEUED`/`FAILED` rows are sent, settled rows are a no-op on replay. Send failures retry with the queue backoff and dead-letter on the final attempt.

**Test contract.** `notifications/email/email.dispatch.test.ts`, `notifications.test.ts` (BR-52 cases).

---

### BR-187 — An `own` scope with no resolvable customer id narrows to nothing

| | |
|---|---|
| **Source** | Derived rule (BR-36 follow-up, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | Customer-own services and repos (`orders`, `fulfilment` tracking/events, `reviews`; the other customer-own modules already complied) |

**Rule.** Several staff roles hold customer-own permissions at `own` (e.g. SUPER_ADMIN / TOHFA_ADMIN on `order.view_own`), but the customer scope dimension is `customer_id`, which a staff principal does not have. A customer-own read or write whose principal has no customer id answers 404 (by-id reads), 403 or an empty list, and never skips the owner predicate: "no customer id" means "no rows", never "all rows". Repo methods for customer-own reads take a mandatory customer id and return nothing when it is empty. Staff read customer orders only through the admin routes (`/admin/orders`, `order.list.view_all`), whose behaviour is unchanged.

**Test contract.** `apps/api/src/modules/orders/own-scope-null-customer.test.ts`: SUPER_ADMIN (no customer id) on every customer-own endpoint gets 403/404/empty and none of another customer's data; the owner still reads; cross-customer is 404; the admin order route still answers.


### BR-190 — Customer profile completeness is computed server-side

| | |
|---|---|
| **Source** | Derived rule (customer app integration, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/` (see test contract) |

**Rule.** `GET /v1/customers/me` and the `user` object of `POST /v1/auth/customer/otp/verify` carry `profileComplete` and `missingFields`. A profile is complete when the name is a real one (not blank and not the sign-up placeholder `TOHFA Customer`, case-insensitive) AND at least one onboarding field (`age`, `gender` or `harvestPreferences`) is set. `missingFields` lists `fullName` when the name is missing and, when no onboarding field is set, `age`, `gender` and `harvestPreferences` (any one of them satisfies the rule). The mobile app routes to onboarding while `profileComplete` is false.

**Test contract.** `customer-profile/customer-profile.completeness.test.ts`, `customer-profile.test.ts`, `auth/customerOtp.test.ts` (BR-190 cases).

---

### BR-191 — A customer sets their own app language

| | |
|---|---|
| **Source** | Derived rule (customer app integration, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/` (see test contract) |

**Rule.** `PATCH /v1/customers/me` accepts `preferredLocale` (`en` or `ta`, anything else is 422), stored on `users.preferred_locale`, and `GET /v1/customers/me` returns it. No other user field becomes editable through this route.

**Test contract.** `customer-profile/customer-profile.test.ts` (BR-191).

---

### BR-192 — WALLET_INSUFFICIENT carries a typed shortfall

| | |
|---|---|
| **Source** | Derived rule (customer app integration, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/` (see test contract) |

**Rule.** A 402 `WALLET_INSUFFICIENT` problem (checkout, wallet transfers, any ledger debit) carries the documented top-level extension members `shortfall`, `balance` and `required`, all decimal money strings with `shortfall = required - balance`. Checkout also keeps `meta.shortfall` for older clients. Built in one place (`wallet/wallet.insufficient.ts`).

**Test contract.** `wallet/wallet.insufficient.test.ts`, `orders/orders.test.ts` (BR-17a), `wallet/wallet.test.ts`.

---

### BR-193 — Per-top-up limits are configuration and are exposed to the app

| | |
|---|---|
| **Source** | Derived rule (customer app integration, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/` (see test contract) |

**Rule.** A digital top-up amount must lie within `system_config` `topup_min_amount` .. `topup_max_amount` (money strings; defaults 100.00 and 50000.00 when unset or malformed, and when min exceeds max). Outside the range is 422 `VALIDATION_FAILED` with `errors['body.amount']` and `meta.topupLimits {min,max}`. `GET /v1/wallets/me` returns `topupLimits {min,max}`.

**Test contract.** `wallet/topupLimits.test.ts`.

---

### BR-194 — The pickup QR carries only a signed order number and pickup code

| | |
|---|---|
| **Source** | Derived rule (customer app integration, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/` (see test contract) |

**Rule.** `GET /v1/orders/{id}` returns `pickupQr.payload` for PICKUP orders (null otherwise): `TOHFA|PICKUP|v1|<orderNumber>|<pickupCode>|<sig>`, `sig` being a truncated HMAC-SHA256 under a key derived from the server secret, so staff can verify it. The handover OTP (BR-20) is never in the payload, and the payload grants nothing by itself.

**Test contract.** `orders/orders.display.test.ts` (BR-194).

---

### BR-195 — Order list rows carry item count and thumbnails

| | |
|---|---|
| **Source** | Derived rule (customer app integration, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/` (see test contract) |

**Rule.** Each row of `GET /v1/orders` has `itemCount` and `thumbnails[]` (at most 3, largest line first): `productName` and `imageUrl`. The image URL is built only from the catalog CDN base and the product icon key (the same helper as the catalog, `catalog/catalog.image.ts`), never from a listing or upload, so it carries no farm information (BR-16). **Amended by BR-263 / BR-324 (2026-12-16):** `imageUrl` is now the crop type's signed admin-uploaded image, or `null` when it has none; the icon-key CDN URL is no longer emitted (it pointed at a picture nobody uploaded).

**Test contract.** `orders/orders.test.ts` (BR-195 DB case).

---

### BR-196 — A customer can cancel their own OPEN support ticket

| | |
|---|---|
| **Source** | Derived rule (customer app integration, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/` (see test contract) |

**Rule.** `POST /v1/support/tickets/{id}/cancel` (permission `support.ticket.create_own`, own tickets only) moves an OPEN ticket to CANCELLED and writes an audit row (`support.ticket.cancel`). Any other status (IN_PROGRESS, RESOLVED, CLOSED, CANCELLED) is 409 `CONFLICT`; another customer's ticket is 404. The admin ticket views show `CANCELLED`. Migration 0160 extends the status CHECK.

**Test contract.** `customer-support/customer-support.test.ts` (BR-196).

---

### BR-197 — Display references on the own ledger and tickets

| | |
|---|---|
| **Source** | Derived rule (customer app integration, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/` (see test contract) |

**Rule.** `GET /v1/wallets/me/transactions` rows add `txnCode` (`TXN-` plus ten hex characters derived from the ledger id) and `orderNumber` (for rows referring to an order, else null); customer tickets add `orderNumber`. The shared admin wallet serializer is unchanged.

**Note (2026-12-07, bug fix).** An online-checkout `ORDER_DEBIT` stores the cart id in `ref_id`, so its `orderNumber` was always null. The ledger is append-only, so the number is resolved at read time through `orders.cart_id` (the wallet owner's own orders only): the order number when the cart produced exactly one order, null when none or several (never a guessed number). No ledger row is changed.

**Test contract.** `wallet/wallet.insufficient.test.ts`, `customer-support/customer-support.test.ts`, `wallet/wallet.order-number.test.ts`, `wallet/wallet.order-number.db.test.ts` (BR-197).

---

### BR-198 — A customer lists their own service-area requests

| | |
|---|---|
| **Source** | Derived rule (customer app integration, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/` (see test contract) |

**Rule.** `GET /v1/service-area-requests/me` (permission `service_area.request.view_own`, CUSTOMER `own`) returns the caller's own requests, newest first, paged (`page`, `limit`), without contact or customer id. A scope with no customer id narrows to nothing (BR-187).

**Test contract.** `serviceability/serviceability.test.ts` (BR-198), `rbac/rbac.test.ts`.

---

### BR-199 — A support ticket takes at most five photos

| | |
|---|---|
| **Source** | Derived rule (customer app integration, added 2026-11-17) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/` (see test contract) |

**Rule.** `POST /v1/support/tickets` accepts at most five `photoUploadIds` (the app allows five); a sixth is 422.

**Test contract.** `customer-support/customer-support.test.ts` (BR-199).

---

### BR-200 — The pre-checkout quote is priced by the checkout's own pricing path and writes nothing

| | |
|---|---|
| **Source** | Derived rule (mobile integration gap B-1, added 2026-11-17). Extends BR-17, BR-22, BR-98, BR-161 |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/orders/` (`orders.pricing.ts`, `orders.service.ts` `priceCart`/`quote`), migration `0170` |

**Rule.** `POST /orders/quote` takes the checkout body (no `Idempotency-Key`) and returns what `POST /orders` would charge for the caller's cart right now: the cart lines, `subtotal`, `deliveryFee`, `handlingFee`, `gstRateBasisPoints`, `gstAmount`, `discount` (0), `totalAmount`, `freeDeliveryThreshold`, `walletBalance`, `walletSufficient` and `shortfall` (total − balance when insufficient, else `0.00`, the same figure as the BR-192 problem member), the cart lock (`lockExpiresAt`, `lockExpired`) and, for a delivery, the chosen slot (BR-201). Quote and checkout call ONE pricing path (`priceCart` → `computeCheckoutTotals`) with the same inputs, so `quote.totalAmount` equals the placed order's `totalAmount` by construction. `total = subtotal + delivery + handling + gst − discount`, integer paise: delivery = `system_config.delivery_fee` for a DELIVERY order below `free_delivery_threshold`, else 0; handling = `system_config.handling_fee` (default `0.00`, pickup and delivery alike, outside the GST base; a missing, malformed or negative value is 0); GST per BR-98. The handling fee is stored on the order (`orders.handling_fee`, migration 0170). A quote reserves, debits, books and creates nothing (it reads the wallet balance without creating a wallet). It fails like checkout does (403 without a customer id per BR-187, 404 without a cart, 404 for a foreign address, 422 for a past date or missing slot, 501 for a non-wallet method or disabled delivery, 409 `SLOT_FULL`), except that an expired lock is reported (`lockExpired: true`), not refused. Permission: `order.place`.

**Test contract.** `apps/api/src/modules/orders/orders.quote.test.ts` (`BR-200a` property test over 300 random carts and configs: quote totals equal what checkout writes, and a quote calls no write method; `BR-200b`..`BR-200d`), `orders.pricing.test.ts` (`BR-200` handling fee and wallet coverage), `orders.quote.db.test.ts` (quote changes no allocation, wallet, cart, slot or order row; the order then placed has the quoted total).

### BR-201 — Delivery slot availability is readable and a full slot is refused with SLOT_FULL

| | |
|---|---|
| **Source** | Derived rule (mobile integration gap G-6, added 2026-11-17). Extends BR-161 |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/delivery-slots/`, `orders.service.ts` |

**Rule.** `GET /delivery-slots?warehouseId=&date=` (permission `order.place`) lists the three slots of the day in enum order, each with `label`, `startsAt`/`endsAt` (Asia/Kolkata windows 08-12, 12-16, 16-20), `capacity`, `booked`, `available` (= capacity − booked, never below 0), `isActive`, `bookable` and `cutoff` (= start − `system_config.delivery_slot_cutoff_minutes`, default 120) with `cutoffPassed`. A day/slot with no `delivery_slots` row is uncapped (`capacity`/`available` null, bookable), exactly as checkout books it. `bookable` = active and not full; that is what checkout enforces, and a quote or checkout on a slot that is not bookable is 409 `SLOT_FULL` (not the generic `CONFLICT`). An unknown or deleted warehouse is 404; a past date (Asia/Kolkata) is 422. The cutoff is enforced at quote and checkout by BR-210 (default 120 minutes is a configurable placeholder, UNCONFIRMED with the owner).

**Test contract.** `apps/api/src/modules/delivery-slots/delivery-slots.test.ts` (`BR-201a`..`BR-201g` plus the HTTP integration), `orders.quote.test.ts` and `orders.quote.db.test.ts` (`SLOT_FULL` at quote and checkout).

### BR-202 — Product detail lists every sellable grade as variants

| | |
|---|---|
| **Source** | Derived rule (mobile integration gap B-3, added 2026-11-17). Extends BR-16, BR-24, BR-181 |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/catalog/` |

**Rule.** `GET /catalog/products/{id}` keeps every existing field (the lowest sellable grade, unchanged) and adds `variants[]`: one entry per sellable grade of the crop, sorted by grade, each `{grade, pricePerKg, availableKg, compareAtPrice, discountPercent, flags{isComingSoon, comingTomorrow, isUnsalable}}`, computed by the same pooled, shelf-capped (BR-100) aggregate as the detail and serialized through the BR-16 allow-list. List rows keep their (id, grade) identity. `ratingAverage`/`ratingCount` (product reviews only; farm ratings untouched, BR-06) are on list items and on the detail. The crop master has no variety grouping field, so no `variety` is exposed; `farm_crops.seed_variety` is farm-side data and never reaches a customer (BR-16).

**Test contract.** `apps/api/src/modules/catalog/catalog.variants.test.ts` (`BR-202a`..`BR-202d`, BR-16 no-farm-field, HTTP integration).

### BR-203 — Cart lines carry a stock flag from the BR-100 shelf figures

| | |
|---|---|
| **Source** | Derived rule (mobile integration gap B-4, added 2026-11-17). Extends BR-22, BR-100 |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/cart/`, `apps/api/src/db/shelfAvailability.ts` |

**Rule.** Every line of a cart response (`GET`/`PUT /cart`, `POST /cart/items`) carries `availability` and `availableKg`. `backed` = the part of the line's hold still on its batch's shelf (`qty_available` − all claims ≥ 0 means fully backed; a batch that is not `ACTIVE` backs nothing); `more` = the further effective ONLINE availability (BR-100) of the same product and grade at the line's warehouse. `UNAVAILABLE` when backed < line quantity (checkout would 409), else `LOW_STOCK` when more < `system_config.cart_low_stock_threshold_kg` (default 2), else `OK`. `availableKg = backed + more`. Computed in integer grams; read-only.

**Test contract.** `apps/api/src/modules/cart/cart.availability.test.ts` (`BR-203a`..`BR-203d` and the HTTP integration: OK, LOW_STOCK, then UNAVAILABLE once the batch leaves the shelf).

### BR-204 — A return carries up to five of the customer's own ISSUE_PHOTO uploads

| | |
|---|---|
| **Source** | Derived rule (mobile integration, added 2026-11-17). Extends BR-155, BR-16 |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/returnRequests/`, migration `0170` (`return_requests.photo_keys`) |

**Rule.** `POST /orders/{orderId}/returns` accepts `photoUploadIds` (0-5): each must be an upload the caller signed with purpose `ISSUE_PHOTO` (the support-ticket photo flow; EXIF/GPS stripped at upload), else 422 and nothing is written. Storage keys are stored; every response (the create response, `GET /returns/me`, `GET /returns/me/{id}`, and the staff list/detail) carries `photos` as short-lived signed read URLs, never keys.

**Test contract.** `apps/api/src/modules/returnRequests/returnRequests.photos.test.ts` (`BR-204a`..`BR-204c`).

### BR-205 — GET /auth/me tells a customer whether their profile is complete

| | |
|---|---|
| **Source** | Derived rule (mobile integration, added 2026-11-17). Extends BR-190, BR-142 |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/auth/` (`buildMe`), reusing `customer-profile.completeness.ts` |

**Rule.** For a `CUSTOMER` user, `GET /auth/me` (and `PATCH /auth/me`, same shape) also returns `profileComplete` and `missingFields`, computed by the BR-190 `profileCompleteness` helper from the user's name and `customers` onboarding fields (a customer with no `customers` row is incomplete). Other user types get neither key. This lets mobile session restore route to onboarding without a second call.

**Test contract.** `apps/api/src/modules/auth/auth.me.completeness.test.ts` (`BR-205a`..`BR-205c`).

### BR-212 — Customer ticket creation accepts an optional Idempotency-Key so a retry never raises a second ticket

| | |
|---|---|
| **Source** | Derived rule (mobile integration, added 2026-11-20). Extends BR-36 |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/customer-support/` (`createTicket`), reusing the shared idempotency store |

**Rule.** `POST /support/tickets` (permission `support.ticket.create_own`) accepts an optional `Idempotency-Key` header (at most 255 characters), scoped to the calling user and the `support_ticket.create` operation. The key is claimed before anything is written: the same key with the same body replays the original ticket (same id, nothing written, no second ticket); the same key with a different body is 409 `IDEMPOTENCY_KEY_REUSED`. Keys are retained 24 hours. A request without the header is never deduplicated: each call raises its own ticket. This lets the mobile client retry after a dropped connection without duplicating the ticket.

**Test contract.** `apps/api/src/modules/customer-support/customer-support.test.ts` (`BR-212: the same Idempotency-Key and body replays the same ticket; a different body is 409`).

---

### BR-213 — An announcement's target decides which permission publishes it, and a warehouse admin is confined to its own warehouse

| | |
|---|---|
| **Source** | Derived rule (added 2026-11-23). Wires the two previously route-less permissions `announcement.system_wide.create` and `announcement.warehouse.create` in `docs/rbac.json` (`source: reqs 6.4`); authoring half of BR-65 / BR-134, whose reader-facing visibility is unchanged |
| **Status** | DERIVED. Three defaults are UNCONFIRMED and need the owner: (a) "retire" is a soft delete (`announcements.deleted_at`), because the table has no `retired_at` column; (b) `ZONE` and `ROLE` announcements cannot be authored at all, because `docs/rbac.json` defines no create code for them; (c) the admin list is confined to what the caller could have published, since there is no announcement read/manage code |
| **Layer** | Server-side, `apps/api/src/modules/admin-announcements/`; `announcements` (`db/migrations/0008_platform.sql`, `0081_announcement_type.sql`); no migration added |
| **Scope** | Track 1 |

**Rule.** `GET /admin/announcements`, `POST /admin/announcements`, `PATCH /admin/announcements/{id}` and `POST /admin/announcements/{id}/retire` are gated by *either* `announcement.system_wide.create` or `announcement.warehouse.create`; a caller holding neither is 403 before the body is read. Which of the two actually applies is decided by the announcement's target — the body's on create, the stored row's on edit and retire — never by a role name:

1. **Target → permission.** `target: SYSTEM_WIDE` requires `announcement.system_wide.create` (SUPER_ADMIN, TOHFA_ADMIN); `target: WAREHOUSE` requires `announcement.warehouse.create` (also MAIN_WH_ADMIN `all`, SUB_WH_ADMIN `own`). A caller that passes the route gate but lacks the code for the requested target is 403 `FORBIDDEN`, and the refused attempt is recorded as one `DENIED` audit row (BR-35b).
2. **Own-warehouse confinement.** With an `own` grant (SUB_WH_ADMIN), `warehouseId` must be one of the caller's assigned warehouses: anything else is 403 `WAREHOUSE_SCOPE_VIOLATION` and nothing is written. `warehouseId` must name a live warehouse (422 otherwise). It is required for `WAREHOUSE` and refused for `SYSTEM_WIDE`.
3. **`ZONE` and `ROLE` cannot be authored.** `docs/rbac.json` defines no `announcement.zone.create` or `announcement.role.create`, so `target: ZONE` / `ROLE` is 422 `VALIDATION_FAILED` on `body.target`. Existing rows with those scopes are still listed, edited and retired, under the system-wide code.
4. **Reads are confined, not refused.** The list and every by-id load are filtered by the same clause: non-`WAREHOUSE` rows for a holder of the system-wide code, `WAREHOUSE` rows within the warehouse grant's scope. A row outside it is absent from the page and 404 on a write — never 403, which would confirm it exists (`docs/rbac.json` `scopeFilters`).
5. **Retire is a soft delete and is idempotent.** Retiring sets `announcements.deleted_at = now()`, which is exactly the clause BR-65 reads, so the announcement stops reaching readers while the row and its read markers survive. A replay returns the row unchanged, writes nothing and does not move `retiredAt`. A retired announcement cannot be edited (409 `INVALID_STATE_TRANSITION`); publish a new one.
6. **Retargeting is not editable.** `PATCH` changes `type`, `title`, `body`, `locale`, `startsAt` and `endsAt` only. Moving a row between targets would be a create under a code the caller may not hold.
7. **Window.** `endsAt` must be after `startsAt` (`announcements_window_chk`); when `startsAt` is omitted it is `now()`. A violation is 422 `VALIDATION_FAILED` on `body.endsAt`, not the database's 500.
8. **Status is derived, never stored:** `RETIRED` (deleted), else `SCHEDULED` (`startsAt` in the future), else `EXPIRED` (`endsAt` passed), else `ACTIVE` — the `ACTIVE` set is exactly what BR-65 shows readers.
9. **Audit (BR-35).** Every mutation writes exactly one `audit_log` row in the same transaction as the change, entity type `announcement`: the target's create permission code on create, `announcement.update` on edit, `announcement.retire` on retire, with before/after images of the editable fields and the warehouse id for warehouse-targeted rows.

**Failure mode if unenforced.** A Sub Warehouse Admin addresses the entire platform, or another warehouse's staff; a hidden row's existence leaks through a 403; a retired notice keeps reaching readers; a retry retires twice and the audit trail claims two actions.

**Test contract.** (`apps/api/src/modules/admin-announcements/admin-announcements.test.ts`, plus the grant rows in `apps/api/src/rbac/rbac.test.ts`)
- `BR-213a` The target picks the permission: a Super Admin publishes both kinds; a Main Warehouse Admin's system-wide attempt is 403 with exactly one `DENIED` audit row and no announcement, while its warehouse announcement succeeds.
- `BR-213b` A Sub Warehouse Admin publishes to its own warehouse and is 403 `WAREHOUSE_SCOPE_VIOLATION` for another; an unknown warehouse is 422; neither writes anything.
- `BR-213c` A row outside the caller's authority is absent from the list and 404 (not 403) on a write.
- `BR-213d` An edit writes one `announcement.update` audit row with before/after images in the same transaction.
- `BR-213e` Retire sets `retiredAt`, is idempotent (a replay writes no second audit row and keeps the first `retiredAt`), removes the announcement from the BR-65 system-message view, and a retired row cannot be edited (409).
- `BR-213f` `status` is derived: `RETIRED` beats the window; `SCHEDULED`, `EXPIRED` and `ACTIVE` follow the stored timestamps.
- `BR-213g` 401 without a token on every route; a caller holding neither create code is 403 before any SQL; `target: ZONE` is 422.

### BR-214 — A farmer application moves DOCS_REVIEW → FARM_VERIFICATION → APPROVED, and each step is gated by verified evidence

| | |
|---|---|
| **Source** | Owner decisions 2026-11-25 (admin application review flow, items 1, 2, 8, 9) |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/farmer-applications/`; `application_status` (`db/migrations/0001`, `0200`) |
| **Scope** | Track 1 |

**Rule.**
1. **Stages.** A draft (`is_draft = true`, stored status `SUBMITTED`) becomes `DOCS_REVIEW` on submit (BR-69). From `DOCS_REVIEW` an admin advances it to `FARM_VERIFICATION` (`POST /admin/farmer-applications/{id}/advance`, `toStatus: FARM_VERIFICATION`). Approval is allowed **only from `FARM_VERIFICATION`**. `REJECTED` is reachable from every non-draft, non-terminal stage except the legacy `AUDIT` value. `INFO_REQUESTED` is BR-217.
2. **`AUDIT` is out of this flow.** The enum value stays in the database, but no transition enters or leaves it. A legacy row already in `AUDIT` can only be read and annotated (BR-218) until the audit work defines its exits.
3. **Docs gate.** `DOCS_REVIEW → FARM_VERIFICATION` requires: at least one `ID_PROOF` and one `FARM_DOC` document (the two submit already requires), every one of those required documents `VERIFIED` under BR-215, and no document of any type `REJECTED`. Otherwise 409 `APPLICATION_DOCUMENTS_NOT_VERIFIED` with `meta.blockers` naming each missing type and each pending or rejected document, and nothing is written.
4. **Approval gate.** Approval additionally requires every step-3 location's FMB review `VERIFIED` under BR-216; the docs gate is re-checked first (a document can be re-uploaded or re-reviewed after advancing). A failed docs gate is 409 `APPLICATION_DOCUMENTS_NOT_VERIFIED`; a failed FMB gate is 409 `APPLICATION_FMB_NOT_VERIFIED`; `meta.blockers` always lists every blocker of both gates.
5. **Wrong stage.** Advancing from anything but `DOCS_REVIEW`, approving from anything but `FARM_VERIFICATION`, or rejecting a draft or `AUDIT` row is 409 `INVALID_STATE_TRANSITION` (approving an `APPROVED` row and rejecting a `REJECTED` row stay 409 `CONFLICT`, BR-146).
6. **Who.** Every mutation needs its own code from `docs/rbac.json`: SUPER_ADMIN and TOHFA_ADMIN hold them at `all`; FARMER_ADMIN reads the queue and the detail (`view`) and holds no mutation code; every other role holds none. Every admin read and write is narrowed by the resolved scope: an application outside it is 404, never 403.
7. **Idempotency and audit.** Approve, reject, request-info, advance, document review, FMB review and note all require an `Idempotency-Key` (422 `VALIDATION_FAILED` without one). A replay with the same key and body returns the first response and writes nothing; the same key with a different body is 409 `IDEMPOTENCY_KEY_REUSED`. Each successful mutation writes one `audit_log` row in the same transaction.

**Failure mode if unenforced.** An applicant becomes a VERIFIED farmer whose Aadhaar was never looked at or whose land boundary is a guess; `FARM_VERIFICATION` is a label nobody can reach; a double-tap approves twice.

**Test contract.** (`apps/api/src/modules/farmer-applications/application-review.test.ts`, plus the grant rows in `apps/api/src/rbac/rbac.test.ts`)
- `BR-214a` Advance moves `DOCS_REVIEW → FARM_VERIFICATION` only when ID_PROOF and FARM_DOC are VERIFIED and nothing is REJECTED; otherwise 409 `APPLICATION_DOCUMENTS_NOT_VERIFIED` naming the blockers, and nothing is written.
- `BR-214b` Approval from `DOCS_REVIEW` (or any stage other than `FARM_VERIFICATION`) is 409 `INVALID_STATE_TRANSITION`.
- `BR-214c` Approval from `FARM_VERIFICATION` with a pending or rejected FMB is 409 `APPLICATION_FMB_NOT_VERIFIED`; with a rejected document it is 409 `APPLICATION_DOCUMENTS_NOT_VERIFIED`.
- `BR-214d` No transition enters or leaves `AUDIT`.
- `BR-214e` A missing `Idempotency-Key` is 422; a replay returns the first response and writes no second history or audit row.
- `BR-214f` An admin whose scope does not cover the application's zone gets 404 on read and on every mutation.

### BR-215 — Each application document is verified or rejected with a reason, and a replaced file is pending again

| | |
|---|---|
| **Source** | Owner decisions 2026-11-25 (item 3) |
| **Status** | DERIVED |
| **Layer** | Server-side, `farmer-applications`; `farmer_application_reviews` (`db/migrations/0201`) |
| **Scope** | Track 1 |

**Rule.**
1. **Identity.** A step-4 document is identified by `documentKey`: the first 32 hex characters of SHA-256 over `docType + "|" + fileUrl`. The key is computed, never stored in the applicant's JSON, so the applicant's own step-4 payload is unchanged.
2. **Decision.** `POST /admin/farmer-applications/{id}/documents/{documentKey}/review` takes `decision: VERIFIED | REJECTED`; `REJECTED` requires a `reason` (5–500 characters) and `VERIFIED` takes none (422 otherwise). Allowed while the application is in `DOCS_REVIEW` or `FARM_VERIFICATION`; any other stage is 409 `INVALID_STATE_TRANSITION`. An unknown key is 404.
3. **Append-only.** Every decision is a new row (actor, time, reason); the current state of a document is its latest decision. A later decision may overturn an earlier one; the earlier one is never edited.
4. **Re-upload resets.** Because the key is derived from the file, a document the applicant replaces (new file, or the same file re-classified to another type) has no decision and is `PENDING` again. No code path has to remember to reset it.
5. **Read.** `GET /admin/farmer-applications/{id}` lists every document with `documentKey`, `required`, and `review { status: PENDING | VERIFIED | REJECTED, reason, reviewedBy, reviewedAt }`.

**Failure mode if unenforced.** An admin's "verified" silently carries over to a different file the farmer uploaded afterwards; a rejection has no reason the farmer can act on.

**Test contract.** (`apps/api/src/modules/farmer-applications/application-review.test.ts`)
- `BR-215a` VERIFIED and REJECTED decisions are stored with actor and time; REJECTED without a reason, or VERIFIED with one, is 422.
- `BR-215b` Replacing a document's file makes it PENDING again; the old decision stays in the table.
- `BR-215c` Review outside `DOCS_REVIEW`/`FARM_VERIFICATION` is 409; an unknown documentKey is 404.
- `BR-215d` Decision rows cannot be updated or deleted (database trigger).

### BR-216 — Each land location's FMB boundary is verified or rejected with a reason before approval

| | |
|---|---|
| **Source** | Owner decisions 2026-11-25 (item 4) |
| **Status** | DERIVED. One default is UNCONFIRMED: a location with no drawn boundary (GPS point only, which BR-69 submit accepts) may still be VERIFIED on the reviewer's judgment — the owner has not said whether a drawn FMB boundary is mandatory for approval |
| **Layer** | Server-side, `farmer-applications`; `farmer_application_reviews` (`db/migrations/0201`) |
| **Scope** | Track 1 |

**Rule.**
1. **Identity.** A location is identified by its step-3 `id`. A decision is bound to a fingerprint of the location's `fmbPolygon` and `areaAcres`; if the applicant redraws the boundary or changes the acreage, the location's FMB review is `PENDING` again.
2. **Decision.** `POST /admin/farmer-applications/{id}/locations/{locationId}/fmb-review` takes `decision: VERIFIED | REJECTED` with the same reason rule as BR-215. Allowed in `DOCS_REVIEW` or `FARM_VERIFICATION`; otherwise 409 `INVALID_STATE_TRANSITION`. Unknown location is 404. A location without an `fmbPolygon` is reported with `hasBoundary: false` so the reviewer can reject it and ask for the sketch (BR-217); whether it may be VERIFIED without one is left to the reviewer (see Status).
3. **Read.** The admin detail returns every location with its `fmbPolygon`, `areaAcres`, `calculatedAreaAcres`, `calculatedAreaHectares`, GPS fields and `fmbReview { status, reason, reviewedBy, reviewedAt }`.

**Failure mode if unenforced.** A farmer is approved on a boundary nobody checked against the FMB sketch, and every listing's land claim inherits the error.

**Test contract.** (`apps/api/src/modules/farmer-applications/application-review.test.ts`)
- `BR-216a` VERIFIED / REJECTED FMB decisions are stored and returned per location; REJECTED needs a reason.
- `BR-216b` Review outside `DOCS_REVIEW`/`FARM_VERIFICATION` is 409; an unknown locationId is 404.
- `BR-216c` Redrawing a boundary makes the location PENDING again.

### BR-217 — "Request more information" is a stored INFO_REQUESTED stage with a checklist, and the applicant resubmits

| | |
|---|---|
| **Source** | Owner decisions 2026-11-25 (item 5) |
| **Status** | DERIVED |
| **Layer** | Server-side, `farmer-applications`; `application_status` value `INFO_REQUESTED` (`db/migrations/0200`); `farmer_application_status_history.requested_items` (`0201`) |
| **Scope** | Track 1 |

**Rule.**
1. **Request.** `POST /admin/farmer-applications/{id}/request-info` is allowed from `DOCS_REVIEW` or `FARM_VERIFICATION` and moves the application to the stored status `INFO_REQUESTED`. Body: `items` (at least one of `FMB_SKETCH`, `AADHAAR`, `PATTA_CHITTA`, `BANK_DETAILS`, `CERTIFICATE`, `OTHER`) and `message` (5–1000 characters). The items are stored as a structured column on the history row, not only inside note text. The application's zone is never changed by a request.
2. **Applicant view.** `GET /farmers/applications/{id}/status` returns `status: INFO_REQUESTED` and `infoRequest { items, message, requestedAt }` while the request is open.
3. **Resubmit.** `POST /farmers/applications/{id}/resubmit` (same possession-of-id model as the other public application routes) re-runs the submit completeness checks (BR-69) and moves `INFO_REQUESTED → DOCS_REVIEW`, keeping the zone. A repeat call after success returns the current state and writes nothing; a draft is 409 `INVALID_STATE_TRANSITION`.
4. **Notification.** The existing `farmer.application.info_requested` event is published when the application has an account; when it has none the request still succeeds and the applicant sees it on the status endpoint.

**Failure mode if unenforced.** "Info requested" is a guess derived from note text; the zone is wiped by the request; the farmer has no way back into review.

**Test contract.** (`apps/api/src/modules/farmer-applications/application-review.test.ts`)
- `BR-217a` Request-info stores INFO_REQUESTED with items and message, keeps `zone_id`, and is refused (409) outside `DOCS_REVIEW`/`FARM_VERIFICATION`; an empty item list is 422.
- `BR-217b` The public status endpoint returns INFO_REQUESTED with the requested items and message.
- `BR-217c` Resubmit moves INFO_REQUESTED → DOCS_REVIEW, keeps the zone, and is a harmless no-op on repeat.
- `BR-217d` An application with no account (`user_id` null) is requested without error and publishes no notification.

### BR-218 — Review notes and every transition record actor, time and note in an append-only history

| | |
|---|---|
| **Source** | Owner decisions 2026-11-25 (item 6) |
| **Status** | DERIVED |
| **Layer** | `farmer_application_status_history` (`db/migrations/0009`, `0201`) |
| **Scope** | Track 1 |

**Rule.**
1. **Notes.** `POST /admin/farmer-applications/{id}/notes` stores a review note (1–1000 characters) at any non-draft, non-terminal stage, without changing the status: a history row with `event_type = NOTE` and `from_status = to_status`.
2. **Every transition** (submit, advance, request-info, resubmit, approve, reject) writes one history row with actor (null only for an anonymous applicant), time and note. Reject stores its `reasonCode` in the `reason_code` column as well as in the note text.
3. **Append-only.** `farmer_application_status_history` rejects UPDATE, DELETE and TRUNCATE at the database level (`app_make_append_only`). Its foreign key to `farmer_applications` is `ON DELETE RESTRICT`: applications are soft-deleted (`deleted_at`), and a hard delete that would erase a review trail is refused.
4. **Read.** `reviewHistory[]` in the admin detail carries `eventType`, `reasonCode` and `requestedItems` next to the existing fields.

**Failure mode if unenforced.** A reviewer's reasoning is lost or rewritten after the fact; a rejected applicant cannot be told why, in a form a report can count.

**Test contract.** (`apps/api/src/modules/farmer-applications/application-review.test.ts`)
- `BR-218a` A note writes one NOTE history row with actor and text and leaves the status unchanged; a draft or terminal application is 409.
- `BR-218b` Reject stores `reason_code` structured.
- `BR-218c` UPDATE and DELETE on `farmer_application_status_history` are refused by the database.

### BR-219 — Approval carries the application's documents into farmer_documents with their verification

| | |
|---|---|
| **Source** | Owner decisions 2026-11-25 (item 7); closes the BR-54 known limitation |
| **Status** | DERIVED |
| **Layer** | Server-side, `farmer-applications` approval; `farmer_documents` (`db/migrations/0003`, `0201`) |
| **Scope** | Track 1 |

**Rule.**
1. In the approval transaction, every step-4 document whose `fileUrl` is the public URL of an upload recorded against this application (`uploads.entity_type = 'farmer_application'`) becomes one `farmer_documents` row: same `doc_type` (`OTHER` allowed, `db/migrations/0201`), the upload's `storage_key`, `mime_type` and `size_bytes`, `is_mandatory` for `ID_PROOF`/`FARM_DOC`, and the document's BR-215 state — `verification_status` (`VERIFIED`, or `UNVERIFIED` for a never-reviewed optional document), `verified_by`, `verified_at`, `reject_reason`. Because BR-214 refuses approval while any document is REJECTED, a REJECTED document never reaches this copy; the column mapping is kept so the copy stays faithful if that gate is ever relaxed.
2. A document whose URL matches no recorded upload is not copied (the same proof rule as BR-54g) and is listed in the approval audit row's `after.uncopiedDocuments`.

**Failure mode if unenforced.** The farmer's profile shows Aadhaar and patta as merely "uploaded" forever, and the verification an admin performed during onboarding is lost.

**Test contract.** (`apps/api/src/modules/farmer-applications/application-review.test.ts`)
- `BR-219a` Approval inserts one `farmer_documents` row per recognised application document with its verification status, verifier and time; a REJECTED document blocks approval and is never copied.
- `BR-219b` A document with no matching upload is not copied and is named in the audit row.

### BR-248 — Admins read a farmer's soil tests read-only, scope-confined, with a signed lab report link

| | |
|---|---|
| **Source** | Owner approval 2026-12-04 (admin farmer-detail Soil tab) |
| **Status** | DERIVED |
| **Layer** | Server-side, `GET /admin/farmers/{farmerId}/soil-tests` (`apps/api/src/modules/soil/soil.admin.routes.ts`); permission `farmer.soil.view` |
| **Scope** | Track 1 |

**Rule.**
1. `farmer.soil.view` is granted `all` to SUPER_ADMIN and TOHFA_ADMIN and `own` (own zone) to FARMER_ADMIN; every other role is 403. A farmer outside the caller's scope (a Farmer Admin's other zones) is the same 404 as an unknown id, never 403 (BR-108a).
2. The response lists every live plot on the farmer's live farms with that plot's latest soil test (latest `test_date`, then `created_at`), or `latestTest: null` when the plot has none.
3. Read-only: there is no write path, so no `audit_log` row.
4. The lab report is returned only as a signed `readUrl` valid for 15 minutes (the same lifetime as admin farmer documents, BR-54c) with its `expiresAt`; the storage key is never returned.
5. Classification labels come from the one shared function and `system_config` bands (BR-40), so the admin sees the same label the farmer sees for the same reading.

**Failure mode if unenforced.** A Farmer Admin reads soil data for farmers outside their zone, a 403 confirms the farmer exists, or a storage key leaks a permanent path to the farmer's lab report.

**Test contract.** (`apps/api/src/modules/soil/soil.admin.test.ts`)
- `BR-248a` A Farmer Admin gets 404 for a farmer in another zone; Farmer, Customer and both warehouse admins get 403.
- `BR-248b` The lab report is a 15-minute signed `readUrl`; the storage key appears nowhere in the response.
- `BR-248c` A plot with no test returns `latestTest: null` and `labReport: null`.
- `BR-40b` The admin labels equal the farmer-side labels for the same reading.

### BR-249 — A customer cancellation and a wallet-refunded return put stock back through the ledger, once
| | |
|---|---|
| **Source** | Owner approval 2026-12-04 (bug: cancel and return refunds restored the wallet but never the stock; no code wrote a restock row) |
| **Status** | DERIVED |
| **Layer** | Server-side, `ordersService.cancelOwnOrder` (`POST /v1/orders/{id}/cancel`) and `returnRequestsService.refundWallet` (`POST /admin/returns/{id}/refund/wallet`); `stock_ledger` movement type `RETURN_IN` (existing enum value, no migration) |
| **Scope** | Track 1 |

**Rule.**
1. **Customer cancellation (BR-247).** When a `CONFIRMED` order is cancelled by its customer, the same transaction that sets `CANCELLED`, writes the history and audit rows and credits the wallet also inserts one `RETURN_IN` `stock_ledger` row per batch the order's checkout `SALE` rows (`ref_type` `ORDER`, `ref_id` the order) took stock from, for exactly that quantity, with `ref_type` `ORDER_CANCEL` and `ref_id` the order. A `CONFIRMED` order has not been packed, so the goods never left the warehouse.
2. **Wallet-refunded return (BR-61).** When a return moves `APPROVED` → `REFUNDED` through the wallet refund, the same transaction as the wallet credit inserts `RETURN_IN` rows (`ref_type` `return_request`, `ref_id` the return) for the `accepted_qty` of every line inspected `GOOD`, on the batch(es) the order's `SALE` rows took that line's crop and grade from. A batch never gets back more than the order took from it, net of what a cancellation or an earlier return of the same order already put back. Quantities are computed in integer grams.
3. **Ledger only.** Stock moves only by those INSERTs; `balance_after`, `qty_available` and a `DEPLETED` batch returning to `ACTIVE` are the existing triggers' work (`trg_stock_ledger_balance`, `trg_stock_ledger_apply`). An `EXPIRED` or `WRITTEN_OFF` batch keeps its status. The rows are append-only like every ledger row (BR-37).
4. **Once.** A replayed cancel is refused by the `CONFIRMED` guard (row locked `FOR UPDATE`) with 409 and restocks nothing; a replayed wallet refund (same or new `Idempotency-Key`) only restocks in the call that moved the return out of `APPROVED` (the conditional status update of BR-61), so it restocks nothing a second time.
5. **Atomic.** The restock, the status change and the wallet credit commit or roll back together: a refused credit leaves no restock row, and a refused restock leaves no credit and no status change. The refund amount and wallet behaviour are unchanged by this rule.

**Not covered — owner decisions (nothing is restocked in these cases).**
- **Damaged or spoiled returns.** A line inspected `DAMAGED` or `SPOILED` is refunded (BR-61, unchanged) but not restocked: no rule says whether such goods may be sold again, or whether they should instead be written off (`WASTAGE`). The `damaged_qty` of a `GOOD` line is not restocked either.
- **Bank-refunded returns** (`REFUND_PENDING_BANK`) are not restocked: the wallet is not credited there and no rule says when the goods count as back.
- **Admin cancellation** (`POST /admin/orders/{id}/cancel`, `fulfilmentService.cancelOrder`) neither refunds the wallet nor restocks; it can cancel from `PACKED`, `READY_FOR_PICKUP`, `DISPATCHED` and `OUT_FOR_DELIVERY`, where whether the goods are back on the shelf is not stated.
- **Allocation buckets.** Checkout moved the line's quantity from `reserved_qty` to `consumed_qty` on its `ONLINE` allocation (BR-12c); a restock does not reverse that, so the restored kilograms are sellable through a DIRECT sale (BR-95k) but do not reappear in the ONLINE bucket.
- A line sold without a batch (no `SALE` row) has nothing to put back.

**Failure mode if unenforced.** Every cancelled order and refunded return permanently removes sellable stock that is physically on the shelf: the ledger and `qty_available` under-count, the batch can read `DEPLETED` while holding produce, stock verification shows phantom surpluses, and farmers' produce is neither sold nor accounted for. Restocking twice on a replay, or outside the refund's transaction, over-counts instead.

**Test contract.** (`apps/api/src/modules/orders/orders.restock.db.test.ts`, `apps/api/src/modules/returnRequests/returnRequests.restock.db.test.ts`)
- `BR-249` cancelling an order restores each consumed batch quantity through the stock ledger (one `RETURN_IN` per batch, sold-out batch back to `ACTIVE`, `qty_available` equals the ledger sum).
- `BR-249` replaying the same cancel does not restock twice.
- `BR-249` a rollback of the wallet credit leaves no restock row; a failed restock rolls back the cancel and its wallet credit.
- `BR-249` a refunded return restores stock through the ledger (GOOD line, accepted quantity); a DAMAGED or SPOILED line is refunded but not restocked.
- `BR-249` replaying the refund (same or new key) does not restock twice; a failed restock rolls back the wallet credit and the `REFUNDED` transition.
- `BR-249` the restock rows refuse UPDATE and DELETE (BR-37).

---

### BR-250 — An admin marks an APPROVED payout PAID with the bank reference, once

| | |
|---|---|
| **Source** | Owner approval 2026-12-04 (missing "mark paid" step: nothing moved a payout to PAID) |
| **Status** | DERIVED |
| **Layer** | Server-side, `POST /admin/payouts/{id}/mark-paid` (`apps/api/src/modules/payouts/`); permission `payout.mark_paid`; `payouts.bank_reference` / `payouts.paid_by` (`db/migrations/0218_payout_mark_paid.sql`) |
| **Scope** | Track 1 |

**Rule.**
1. **Transition.** Only an `APPROVED` payout may be marked paid; it becomes `PAID`. Every other status (`REQUESTED`, `PENDING_APPROVAL`, `PROCESSING`, `PAID`, `FAILED`, `REVERSED`, `REJECTED`) is 409 `INVALID_STATE_TRANSITION` and nothing is written. The payout row is locked for the check, and the UPDATE repeats `status = 'APPROVED'`, so two admins cannot both mark it.
2. **Reference.** The body is `bankReference` (required, trimmed, 1 to 64 characters) and optional `paidAt` (ISO date-time, defaults to now, a future time is 422 `VALIDATION_FAILED`); unknown fields are 422. `bank_reference`, `paid_at` and `paid_by` (the acting admin) are written on the payout. A CHECK keeps `bank_reference` and `paid_by` set together, and only with `paid_at`.
3. **Replay-safe.** `Idempotency-Key` is required (missing or blank is 422). The key is claimed in `idempotency_keys` in the same transaction (BR-72 discipline, operation `payout.mark_paid`): a replay by the same admin with the same request returns the original 200 body and writes nothing; the same key with a different request is 409 `IDEMPOTENCY_KEY_REUSED`; a refused attempt leaves no claim.
4. **Audit.** One `audit_log` row (`payout.mark_paid`, before `APPROVED`, after `PAID` with the reference and paid time) is written in the same transaction; if anything after the UPDATE fails, neither the status, the reference nor the audit row survives.
5. **Who.** `payout.mark_paid` is `all` for SUPER_ADMIN and TOHFA_ADMIN (UNCONFIRMED implementer default: BR-31 lets both release payouts, and the dual approval has already happened); every other role is 403. No grant is narrower than `all`, so an unknown payout id is the only 404.
6. **No ledger movement.** Marking paid writes no `wallet_transactions` row and does not set `payouts.wallet_txn_id`: farmers are paid per accepted goods receipt (BR-144) and no rule says a payout credits or debits a farmer wallet. Whether a payout should post a `PAYOUT_DEBIT` (or anything else) to a farmer wallet is an open owner decision. Not done either: a farmer notification on PAID, completing a `payout_batches` row when all its payouts are paid, and uniqueness of a bank reference across payouts.

**Failure mode if unenforced.** Payouts stay APPROVED forever (no path reaches PAID), so the farmer and finance cannot tell a paid payout from an unpaid one; or a retry or double click records the payment twice, a payout that was never approved is marked paid, or a PAID status exists with no audit trail of who recorded it.

**Test contract.** (`apps/api/src/modules/payouts/payout-mark-paid.test.ts`)
- `BR-250` mark-paid moves an APPROVED payout to PAID with the bank reference (stored `bank_reference`, `paid_by`, `paid_at`; `paidAt` defaults to now).
- `BR-250` replaying the same Idempotency-Key changes nothing the second time; a new key is 409; a different request on the key is 409 `IDEMPOTENCY_KEY_REUSED`.
- `BR-250` marking a payout that is not APPROVED is refused (409) and changes nothing (every other status).
- `BR-250` writes exactly one audit_log row in the same transaction (a forced failure after the update leaves no PAID status and no audit row).
- `BR-250` a user without the permission gets 403 and an out-of-scope (unknown) payout is 404.
- `BR-250` no wallet ledger row is written and `audit_log` stays append-only.

### BR-251 — Online checkout issues the customer's SALE_RETAIL invoice in the order transaction, farm-anonymous, GST from config

| | |
|---|---|
| **Source** | Owner approval 2026-12-04 (online checkout issued no invoice although BR-16b assumes one); extends BR-16, BR-17, BR-98, BR-128 |
| **Status** | DERIVED (seller legal name / GSTIN / address / state code are EMPTY until the client supplies them: owner input) |
| **Layer** | Server-side, `ordersService.checkout` → `invoicesService.issueForOnlineOrder` (`apps/api/src/modules/invoices/`); `db/migrations/0221_invoice_credit_notes_and_payment_ref.sql` |
| **Scope** | Track 1 |

**Rule.**
1. **Same transaction.** Every successful `POST /orders` (channel `ONLINE`) issues exactly one `SALE_RETAIL` invoice, status `ISSUED`, inside the checkout transaction, after the wallet debit, the order and its `SALE` stock ledger rows. If the invoice cannot be issued the whole checkout rolls back (no debit, no order, no stock movement). The order's money is unchanged: the invoice is built from the stored order.
2. **Number.** From the existing gap-free `R` series counter (migration 0062): `TOH/<fiscal year>/R/<seq>`.
3. **Lines.** One line per order item: description `<crop_master.name> - <grades.name>` (product and grade only), qty, unit (`crop_master.default_unit`), unit price and line total as stored on the order item, HSN from `crop_master.hsn_code` when set (else the existing `0709` default). A delivery fee and a handling fee, when charged, are one line each (qty 1, no HSN, GST rate 0: fees are not taxed, BR-200).
4. **GST.** The goods lines carry the rate checkout priced with, `system_config.retail_gst_rate_percent` (BR-98, default 0, never a constant); the invoice GST is the order's `gst_amount` (once per invoice on the goods subtotal), split CGST/SGST to the paisa. Lines + GST must equal the order total exactly in integer paise; an order that does not add up (e.g. a non-zero discount, which an invoice line cannot carry) is refused, never invoiced with a different amount.
5. **Payment and bill-to.** `payment_wallet_txn_id` is the checkout's `ORDER_DEBIT` wallet transaction (served as `paymentReference`). `bill_to` is the customer's `users.full_name` and, for a delivery order, their own delivery address (line1, line2, city, district, state, pincode only: never lat/lng or the free-text landmark). The buyer name and GSTIN on the detail stay live (BR-128).
6. **Seller.** TOHFA from the `invoice_seller_*` system_config keys (migration 0180). They ship empty: the detail returns empty strings and the PDF prints "not configured"; no company name or GSTIN is ever invented.
7. **Farm-anonymous (BR-16).** The line text and bill-to are built from an allow-list of reference and customer columns; no batch, allocation, farm or farmer column is read, so no farmer id or name, farm name, village/taluk, GPS or FMB data reaches the invoice detail, its lines or its PDF.
8. **Idempotent.** The invoice is stored under the key `order-invoice:<orderId>`: a replayed checkout returns the original order (BR-17b) and no second invoice is issued.

**Failure mode if unenforced.** A customer pays and gets no tax document; the invoice disagrees with the wallet debit; or the invoice names the farm the produce came from.

**Test contract.** (`apps/api/src/modules/invoices/invoices.checkout.test.ts`, `apps/api/src/modules/orders/orders.quote.test.ts`, `apps/api/src/modules/orders/orders.test.ts`, `apps/api/src/seed/demo/demoSeedStageD.db.test.ts`)
- `BR-251a` One line per item plus one per charged fee; totals equal the order total in paise; bill-to is the customer's name and own address; issued on the checkout transaction with the debit as payment reference; an invoice failure fails the checkout.
- `BR-251b` GST at the configured rate equals the order GST, split CGST/SGST exactly.
- `BR-251c` Idempotent on the order: a second issue (or a replayed checkout) inserts nothing.
- `BR-251d` An order whose lines + GST do not equal its total, or a non-ONLINE order, is refused.
- `BR-16` The customer's checkout invoice detail and PDF contain no farmer id, farmer name, farm/batch code or mobile; another customer gets 404. Every seeded online order has exactly one SALE_RETAIL invoice whose total equals the order total, and none contains a demo farmer's name, farm name, village, survey number or GPS.

---

### BR-252 — A credit note is its own invoice type, numbered CN, never exceeds what it credits, and stays farm-anonymous

| | |
|---|---|
| **Source** | Owner approval 2026-12-04 (no credit-note type, series or code existed) |
| **Status** | DERIVED (the reason codes and the sale-invoices-only restriction are UNCONFIRMED implementer defaults; wired into the customer cancellation and the wallet-refunded return 2026-12-04, rule 8) |
| **Layer** | Server-side, `invoicesService.issueCreditNote(tx, ...)` and `invoicesService.creditOrderRefund(tx, ...)` (`apps/api/src/modules/invoices/invoices.service.ts`), called from `ordersService.cancelOwnOrder` and `returnRequestsService.refundWallet`; `db/migrations/0220_invoice_type_credit_note.sql`, `0221_invoice_credit_notes_and_payment_ref.sql` |
| **Scope** | Track 1 |

**Rule.**
1. **Shape.** Invoice type `CREDIT_NOTE`, numbered from its own `CN` series (`TOH/<fy>/CN/<seq>`), with `original_invoice_id` (the credited invoice) and `credit_reason` (`ORDER_CANCELLED`, `RETURN_REFUND`, `ADMIN_ADJUSTMENT`). CHECKs require both on a credit note and forbid both on every other type. Amounts are positive (the 0007 CHECKs); the type carries the credit sign. `POST /admin/invoices` cannot create a `CREDIT_NOTE`.
2. **What can be credited.** Only an `ISSUED` `SALE_RETAIL` or `SALE_B2B` invoice (other types 422 `VALIDATION_FAILED`, other statuses 409 `INVALID_STATE_TRANSITION`, unknown 404).
3. **Amount.** No amount and no lines: a full credit (an exact copy of the original's lines and totals, or the remaining balance after earlier partial credits). `amount`: one line "Credit against invoice <number>". `lines`: named original lines with a quantity (at most the original's) and a gross amount (at most that line's share of the original total); the descriptions are copied from the original, never supplied. GST is credited in the original's taxable:GST proportion, exact in paise. The sum of an invoice's credit notes never exceeds its total (422); the original is row-locked, so concurrent credits serialize.
4. **Status.** The original becomes `CREDIT_NOTED` when its credits reach its total; a partial credit leaves it `ISSUED`, and what remains creditable is its total minus its credit notes.
5. **Audit and idempotency.** Runs on the caller's transaction and writes one `audit_log` row (`invoice.credit_note.issue`, before/after the original's status and credited sum) there. Idempotent on its key: a replay returns the same credit note; the key on a different invoice is 409 `IDEMPOTENCY_KEY_REUSED`.
6. **Farm-anonymous and own-scope (BR-16, BR-36).** The credit note copies the original's customer, order and bill-to, so the customer reads it through `GET /invoices`, `GET /invoices/{id}` and `/download` (`invoice.view_own`, no new permission) and another customer gets 404. The reason is a code; the caller's free-text note goes to the audit row only, never to the invoice.
7. **Reads of "the order's invoice"** (customer order list, sales read, revenue detail, admin order detail) ignore credit notes.
8. **Issued when money goes back (BR-247, BR-61).** In the same transaction as the wallet credit and the restock (BR-249), against the order's checkout invoice (the `SALE_RETAIL` stored under `order-invoice:<orderId>`, BR-251):
   - **Customer cancellation** (`POST /orders/{id}/cancel`): a full credit (the invoice's whole remaining balance, a copy of the original when nothing was credited), reason `ORDER_CANCELLED`, key `credit-note:cancel:<orderId>`, `paymentReference` the cancel's `ORDER_REFUND` wallet transaction. The original becomes `CREDIT_NOTED`.
   - **Wallet-refunded return** (`POST /admin/returns/{id}/refund/wallet`): an amount credit equal to the refunded amount (one line "Credit against invoice <number>"), reason `RETURN_REFUND`, key `credit-note:return:<returnId>`, `paymentReference` the refund's wallet transaction; issued only by the call that moves the return out of `APPROVED`, and not at all when the refund is zero. The original stays `ISSUED` until its credits reach its total (rule 4).
   - **Once and atomic.** The keys are fixed per cancel / per return, so a replay (a 409 cancel, a same- or new-key refund) never issues a second credit note; a refused credit note rolls back the wallet credit, the restock and the status change with it.
   - **Skipped, not refused:** an order with no checkout invoice (placed before BR-251), or whose invoice is no longer `ISSUED` (cancelled, or already fully credited by something else), gets no credit note and the refund proceeds unchanged; the cancel / refund audit row records `creditNote: {outcome: "SKIPPED", reason}`.
   - **Not covered:** the admin cancellation (`POST /admin/orders/{id}/cancel`) refunds nothing and so issues no credit note; a bank-refunded return (`REFUND_PENDING_BANK`) moves no money through TOHFA and issues none (owner decisions, as in BR-249).

**Failure mode if unenforced.** A cancellation or return leaves a valid tax invoice for money that was refunded; an invoice is credited twice; or a credit note leaks an admin's note naming the farm.

**Test contract.** (`apps/api/src/modules/invoices/invoices.checkout.test.ts`, `apps/api/src/modules/invoices/invoices.credit-note.test.ts`)
- `BR-252a` A full credit copies the original, is numbered in the CN series, flips the original to CREDIT_NOTED, writes one audit row; a replay returns the same credit note.
- `BR-252b` Partial credits (by amount or by lines) leave the original ISSUED until they reach its total; GST is split in proportion, exact in paise.
- `BR-252c` Credits never exceed the total, including two concurrent credits.
- `BR-252d` The database refuses a credit note without an original, a sale invoice with one, and an unknown reason; a key reused on another invoice is 409.
- `BR-252e` Only an ISSUED sale invoice is creditable; the customer reads and downloads their own credit note (no farm identity, no audit note) and another customer gets 404.
- `BR-252` (`apps/api/src/modules/invoices/invoices.refund-credit.db.test.ts`) cancelling an order issues a full credit note for the invoice in the same transaction; a refunded return issues a credit note for the refunded amount; the original becomes CREDIT_NOTED only when its credits reach its total; replaying a cancel or refund (same or new key) does not issue a second credit note; a failed credit note rolls back the wallet credit and restock (cancel and refund); an order without a checkout invoice is cancelled and refunded as before with no credit note.
- `BR-16` the credit note issued by a cancellation (detail and PDF) contains no farmer id or name, farm name, batch code or plot.
- `BR-252` / `BR-16` (`apps/api/src/seed/demo/demoSeedStageD.db.test.ts`) every cancelled or refunded seeded order has a credit note whose total equals the wallet refund; seeded credit notes contain no farm-identifying text.

---

### BR-253 — A farmer may list only a crop they grow

| | |
|---|---|
| **Source** | Owner approval 2026-12-07 (Create Listing offered every active crop in `crop_master`, so a farmer could list produce they do not grow) |
| **Status** | DERIVED |
| **Layer** | Server-side, `listingsService.listGrowableCrops` (`GET /listings/growable-crops`) and `listingsService.createListing` (`POST /listings`) in `apps/api/src/modules/listings/`; permission `listing.create_own` for both |
| **Scope** | Track 1 |

**Rule.**
1. **Grows.** A farmer grows a crop when at least one `farm_crops` row for that crop, not soft-deleted (`deleted_at IS NULL`), sits on one of the farmer's own plots (`farm_crops.plot_id` → `plots.farm_id` → `farms.farmer_id` = the farmer; the plot and the farm are not soft-deleted either, the same ownership test as `crops.repo isPlotOwnedByFarmer`), with status `GROWING` or `HARVESTED`. `PLANNED` and `FAILED` do not count.
2. **Create.** `POST /listings` refuses a `cropId` the farmer does not grow with 422 `LISTING_CROP_NOT_GROWN` and writes nothing. The check runs after the certificate, market-block, free-tier and `REJECT`-grade gates and before the fair-price-ceiling lookup, so a crop the farmer does not grow is never reported as a missing or exceeded ceiling. A replay of an `Idempotency-Key` that already created a listing still returns the original 201 listing (BR-68), even if the crop has since stopped counting as grown.
3. **Picker.** `GET /listings/growable-crops` returns `{ items: [{ id, slug, name, nameTa }] }`: each crop the caller grows (rule 1) exactly once, active and not deleted in `crop_master`, ordered by name. Nothing else (no plot, farm, status or dates). A caller with no farmer profile gets an empty list, never 403 (cross-scope reads are empty). `GET /farmers/me/crop-master` is unchanged and still returns every active crop (the new-crop picker needs it).

**Failure mode if unenforced.** A farmer lists (and TOHFA buys) produce the farmer has no planting record for, so the listing cannot be traced back to a plot, and the Create Listing picker offers crops the farmer then cannot honestly sell.

**Test contract.** (`apps/api/src/modules/listings/listings-crop-grown.test.ts`, `apps/api/src/modules/listings/listings-crop-grown.db.test.ts`, `apps/mobile/src/roles/farmer/tests/create_listing_crop_picker.test.tsx`)
- `BR-253` creating a listing for a crop the farmer does not grow is 422 `LISTING_CROP_NOT_GROWN`; no listing number is drawn, no ceiling is looked up and no row is inserted.
- `BR-253` a crop the farmer grows (GROWING or HARVESTED) passes the gate and the listing is created as before.
- `BR-253` an idempotent replay of a created listing returns the original listing without re-running the gate.
- `BR-253` the picker returns only `{ id, slug, name, nameTa }` per crop, and an empty list for a caller with no farmer profile.
- `BR-253` (database) a GROWING or HARVESTED crop counts; PLANNED, FAILED, a soft-deleted `farm_crops` row, a soft-deleted plot or farm, and another farmer's plot do not; a crop on two plots appears once; an inactive crop is not offered.
- `BR-253` (mobile) Create Listing step 1 loads its crops from `GET /listings/growable-crops`, not `/farmers/me/crop-master`, and shows "Add a crop to your farm first" when the list is empty.
- `BR-253` (`apps/api/src/seed/demo/demoSeedReconciliation.db.test.ts`) every seeded listing's crop is grown by its farmer.

---

### BR-254 — Completing a crop's first and last growth milestone moves the crop's stage

| | |
|---|---|
| **Source** | Owner approval 2026-12-07 (a crop's status could change only through `PATCH /farmers/me/crops/{id}`, which no screen uses, so a `PLANNED` crop could never become `GROWING`); extends BR-57 and BR-46 |
| **Status** | DERIVED |
| **Layer** | Server-side, `cropMilestonesService.updateMilestone` (`apps/api/src/modules/crop-milestones/`), writing the crop through `updateFarmCropForFarmer` and `cropsRepo.updateFarmCrop` (`apps/api/src/modules/crops/`); BR-46's partial unique index `uq_farm_crops_one_growing_per_plot`. Permission `farmer.crop_milestone.manage_own` (unchanged) |
| **Scope** | Track 1 |

**Rule.** "First" and "last" are the lowest and highest stage order in the crop's own milestone set (the order the list endpoint returns). They are decided by sort order only, never by stage code, so a crop whose stages are named freely by the admin (BR-264, e.g. "Nursery sowing" ... "Repeat cuts") starts and finishes the same way (proved by `BR-264e`). Completing means the milestone moves from `PENDING` or `SKIPPED` to `COMPLETED`; reverting means it moves from `COMPLETED` to `PENDING`.
1. **Start.** Completing the first milestone of a `PLANNED` crop moves the crop to `GROWING`. If `planted_on` is empty it becomes the milestone's `completedOn`; an existing `planted_on` is never overwritten.
2. **One growing crop per plot (BR-46).** If the move would give the plot a second live `GROWING` crop, the whole update is rejected with 409 `CROP_PLOT_ALREADY_GROWING` and the milestone stays unchanged (same transaction, nothing partly applied). A concurrent request that wins the race is caught by the database index and answered the same way.
3. **Finish.** Completing the last milestone of a `GROWING` crop moves it to `HARVESTED` and sets `actual_harvest_on` to the milestone's `completedOn` (today in Asia/Kolkata when absent). `actual_yield_kg` is not changed.
4. **Undo.** Reverting the last milestone of a `HARVESTED` crop moves it back to `GROWING` (409 `CROP_PLOT_ALREADY_GROWING` if another crop now grows on the plot) and clears `actual_harvest_on`. Reverting the first milestone of a `GROWING` crop that has no other completed milestone moves it back to `PLANNED` (`planted_on` is kept). Any other revert, including `COMPLETED` to `SKIPPED`, moves nothing.
5. **No-ops and exclusions.** `SKIPPED` never moves a crop. A `FAILED` crop never moves. Middle milestones never move a crop. Each move starts from one status only, so a move to the status the crop already has never happens (re-running an update, or re-seeding data that already has its final status, writes no crop row). Completion order is not enforced (BR-57 does not), so completing the last milestone of a `PLANNED` crop moves nothing. A crop with a single milestone starts on its completion and is not also finished by the same call.
6. **Dates stay in order (BR-254i, BR-254j).** A move must keep `planted_on` on or before `actual_harvest_on` (the database also enforces it: `farm_crops_harvest_after_planting_chk`). Finishing with a completion date before `planted_on` (a backdated `completedOn`, or a stored one older than a later-changed `planted_on`), or starting with a completion date after an existing `actual_harvest_on`, is rejected with 422 `VALIDATION_FAILED` on `body.completedOn`, and the whole update is rolled back (nothing written). The same day is allowed. **Owner decision 2026-12-07: reject, never clamp the date.** An update that moves no crop is not checked and behaves exactly as before.
7. **No lost update (BR-254k).** The crop write is conditional on the status the move was decided from (`AND status = <from>`). The crops `PATCH` and the admin paths take no farmer lock, so if another request changed the crop's status meanwhile (for example to `FAILED`), the milestone update is rejected with 409 `CONFLICT`, nothing is written, and the other request's status stands.
8. **Same transaction, lock and audit.** The move runs inside the milestone update's transaction, under the farmer-row lock of BR-57e. The `crop_milestone.update` audit row's after-image gains `cropStatusTransition: { from, to }` (status codes only) when the crop moved, and `changedFields` names it.
9. **Contract.** `PATCH .../milestones/{id}` answers the milestone plus `cropStatus` (the crop's status after the call); `GET .../milestones` and `POST .../milestones/initialize` carry `cropStatus` on the envelope (the status read under the farmer lock when the GET initialises).

**Open items awaiting an owner decision (not stated by this rule).** (i) Finishing a crop records no harvest yield: `actual_yield_kg` stays as it was (usually empty), because the milestone screen has no yield input. (ii) Completion order is not enforced, so a farmer can complete the last milestone first; on a `PLANNED` crop that moves nothing. If the first milestone is completed afterwards, the crop starts (`GROWING`) with every milestone already `COMPLETED`, and the finish never happens on its own: it is stuck until the last milestone is completed again (`COMPLETED` -> `SKIPPED` or `PENDING`, then `COMPLETED`), or the crop is moved through `PATCH /farmers/me/crops/{id}`. A crop whose only milestone is both first and last ends in the same state. (iii) Undoing the start keeps the `planted_on` that the start filled in.

**Failure mode if unenforced.** A crop the farmer is visibly growing stays `PLANNED` for ever, so it is never counted as grown (BR-253 refuses its listing), BR-42b refuses its diary entries, and the produce calendar and harvest history are wrong.

**Test contract.** (`apps/api/src/modules/crop-milestones/crop-milestones.test.ts`, `apps/api/src/modules/crop-milestones/crop-milestones.crop-status.db.test.ts`)
- `BR-254a` Completing the first milestone of a `PLANNED` crop makes it `GROWING`; `planted_on` is set only when it was empty (to the completion date, or today when none is sent).
- `BR-254b` When the plot already grows another crop the update is 409 `CROP_PLOT_ALREADY_GROWING`, the milestone and the crop are unchanged and no audit row is written.
- `BR-254c` Completing the last milestone of a `GROWING` crop makes it `HARVESTED` with `actual_harvest_on` = the completion date (or today); the yield is untouched.
- `BR-254d` Undo: the last milestone back to `PENDING` re-opens a `HARVESTED` crop as `GROWING` and clears `actual_harvest_on` (409 when the plot grows another crop); the first back to `PENDING` returns a `GROWING` crop to `PLANNED` only when no other milestone is completed; every other revert moves nothing.
- `BR-254e` `SKIPPED`, a `FAILED` crop, a middle milestone, an out-of-order last completion and a move to the status the crop already has (including re-completing a completed milestone) write no crop row.
- `BR-254f` The `crop_milestone.update` audit row records `cropStatusTransition: { from, to }` when the crop moved and nothing when it did not.
- `BR-254g` A `GROWING` crop committed by a concurrent transaction while the milestone update waits on the index is answered 409 and the milestone is rolled back.
- `BR-254h` The update and list (and initialize) responses carry `cropStatus` and match their schemas; an auto-initialising GET returns the status read under the lock.
- `BR-254i` Finishing with a completion date before `planted_on` (sent, or a stale stored date) is 422 `VALIDATION_FAILED` on `body.completedOn`, never a 500; milestone, crop and audit are unchanged; the planting day itself is accepted; a backdated date on an update that moves nothing behaves as before.
- `BR-254j` Starting a crop whose new `planted_on` would fall after its `actual_harvest_on` is 422 `VALIDATION_FAILED` on `body.completedOn`; nothing is written; the harvest day itself is accepted.
- `BR-254k` A crop status changed by a concurrent request after the milestone update read it is answered 409 `CONFLICT`; the other request's status stands and the milestone is rolled back.

### BR-255 — The admin produce calendar also shows every farm diary activity, with its category and sub-activity

| | |
|---|---|
| **Source** | Owner request 2026-12-07 (the admin Crop & Produce Calendar showed plantings, growth stages and harvests, but none of the farm activity farmers log in the diary); extends BR-142; reads the diary of BR-42 / BR-45 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/admin-produce/` (`adminProduceRepo.listCalendarEvents` / `getCalendar`, `adminProduceService`, `admin-produce.schema.ts`). Permission `produce.calendar.view_consolidated` (unchanged, no new code in `docs/rbac.json`). Read-only, no audit row, no schema change |
| **Scope** | Track 1 |

**Rule.**
1. **One event per diary entry.** `GET /v1/admin/produce/calendar/events` returns a fourth event type, `ACTIVITY`, for every `diary_entries` row with `deleted_at IS NULL` whose `activity_on` is the requested date. The event's `date` is `activity_on`, `stage` is null, and `record` is the entry's crop record (`diary_entries.farm_crop_id`) with the crop, farmer, zone and the crop's plot, exactly as for the other event types.
2. **Same visibility, scope and filters as BR-142.** The entry is reached through its crop record, so it is shown only when the crop record, its plot, farm, farmer, user and crop are not soft-deleted, and only when the crop record is visible to the caller (BR-142 rule 2: Super Admin, Tohfa Admin and Main WH Admin all; Farmer Admin its zones; Sub WH Admin its warehouse's zones). Out-of-scope requests return an empty result, never 403. The `farmerId`, `zoneId`, `cropId`, `q` and `status` filters apply to the crop record exactly as for the other event types. `diary_entries.farm_crop_id` was `NOT NULL` (0021), so there was no entry without a crop to exclude. **Amended 2026-12-09 by BR-271:** since migration 0234 a FARM entry has `farm_crop_id` NULL; it has no crop record, so it is never an `ACTIVITY` event, never counted in `activity`, and never in a record's `related.diaryEntryCount`.
3. **`activity` on every item.** Every event item carries `activity`: for `ACTIVITY`, `{ id, categoryKey, categoryName, categoryNameTa, subActivityKey, subActivityName, subActivityNameTa }` (`id` is the diary entry id; Tamil names are null when the taxonomy has none); for `PLANTING`, `GROWTH_STAGE` and `HARVEST`, null. The response has no language switch; the app picks the English or Tamil name.
4. **Names come from the taxonomy, by key, whatever it holds now.** Category and sub-activity names are read from `diary_activity_categories` and `diary_sub_activities` by key at request time, with a left join and no `is_active` filter. A type an admin adds through BR-45 labels its entries with no code or deploy change; a type later renamed shows its current name; a deactivated type still labels its historic entries. A key with no taxonomy row (not possible while the foreign keys hold) is labelled with the humanised key (the part after the last `.`, underscores as spaces, first letter capitalised) and the event is never dropped.
5. **Month markers.** Each day of `GET /v1/admin/produce/calendar` gains `activity`, the number of `ACTIVITY` events that day under the same scope and filters. A day with only diary activity is listed. `planting`, `growthStage` and `harvest` are unchanged.
6. **Total, stable paging.** Day events are ordered by event type (`GROWTH_STAGE`, `HARVEST`, `PLANTING`, `ACTIVITY`: the three older types keep their earlier relative order and diary activities, which can be many per day, come last), then crop record id, then a tie-breaker id: the milestone id for `GROWTH_STAGE`, the diary entry id for `ACTIVITY` (one crop can have several of either on one day), none for `PLANTING` and `HARVEST`. The cursor carries all three, so no event is skipped or repeated across pages. A cursor issued before this rule (event type and record id only) is still accepted and resumes after that pair, as it did before. Any other cursor is 422 `VALIDATION_FAILED`.
7. **Nothing else changes.** `GET /admin/produce/records`, its `total`, the record detail and the filter options do not read diary entries; their results are unchanged.

**Failure mode if unenforced.** The admin calendar hides most of what happens on the farms (weeding, ploughing, spraying), so an admin cannot see from it whether a crop is being looked after; a Farmer Admin could see diary activity of another zone's farmers; a newly added activity type would show as nothing until a developer changed code; or a page boundary inside a busy day would skip or repeat activities.

**Test contract.** (`apps/api/src/modules/admin-produce/admin-produce.test.ts`, `apps/api/src/modules/admin-produce/admin-produce.activity.db.test.ts`)
- `BR-255a` A diary entry appears as an `ACTIVITY` event on its `activity_on` date, not on another day, with its crop record, plot, category and sub-activity keys and English and Tamil names.
- `BR-255b` A Farmer Admin of zone A sees zone A activities only; asking for zone B or a zone B farmer returns no events and no month days (not 403); Super Admin sees both.
- `BR-255c` The farmer, zone and crop filters apply to activities; filtering by crop Y drops crop X's activities.
- `BR-255d` Month days carry `activity` counting that day's entries (a day with only activity is listed; next month's entries are not); a day without `activity` fails the schema.
- `BR-255e` Paging with limits 1, 2 and 3 through one crop's same-day planting, harvest, two growth stages and seven diary entries returns every event once, in the same order as one page; cursors issued before BR-255 resume after their (event type, record id) pair; malformed cursors are 422.
- `BR-255f` Soft-deleted diary entries, crop records, plots and farms hide their activities from events and month counts.
- `BR-255g` Every item of every type validates against the strict schema; `activity` is required on every item, non-null only for `ACTIVITY`; extra keys are rejected.
- `BR-255h` Adding diary entries changes neither the crop records list nor its `total`, nor the planting, growth-stage and harvest counts; the records query does not read `diary_entries`.
- `BR-255i` A category and sub-activity created through the BR-45 taxonomy service label a diary entry on the calendar with their new names, with no code change.
- `BR-255j` A deactivated sub-activity, and a deactivated and renamed category, still label their historic entries (with the current name); a key with no taxonomy row is labelled with the humanised key.

**Open items (not decided by this rule).** (i) `diary_entries` has no index on `activity_on` alone (only `(farmer_id, activity_on)` and `farm_crop_id`), so the all-farmers day and month queries scan the table; an index (`activity_on WHERE deleted_at IS NULL`) needs a migration if the diary grows large. (ii) The diary entry's own `plot_id` is not used; the event shows the crop record's plot (they are the same plot when the entry was logged through the diary API).

### BR-256 — An admin can list the whole diary activity taxonomy, with its sub-activities, retired rows included

| | |
|---|---|
| **Source** | Owner request 2026-12-07 (the admin Crop Data "Diary activity" tab was empty: it had no list of the categories and sub-activities farmers pick in New Entry); reads the taxonomy of BR-45 and extends the admin list of BR-146 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/farm-diary/` (`farm-diary.admin.routes.ts`, `diaryTaxonomyAdminService.listCategories`, `farmDiaryRepo.listAllTaxonomy`, `farm-diary.schema.ts`). Permission `admin.diary_taxonomy.manage` (unchanged: the same one the BR-45 writes use; no new code in `docs/rbac.json`, only its description now says it also covers listing). Read-only, no audit row, no schema change |
| **Scope** | Track 1 |

**Rule.**
1. **Everything, nested.** `GET /v1/admin/diary/categories` returns `categories`: every row of `diary_activity_categories`, active or not, each with `subActivities`, every row of `diary_sub_activities` of that category, active or not. A category with none has `subActivities: []`. Each category carries `key, name, nameTa, iconKey, sortOrder, isActive`; each sub-activity `key, categoryKey, name, nameTa, sortOrder, isActive`.
2. **Order.** Categories, and the sub-activities within a category, are ordered by `sortOrder`, then `key` (so the order is total). This is the same rule the farmer's `GET /farmers/me/diary/taxonomy` and the BR-146 summary use, so a tie on `sortOrder` shows the same order in all three; `name` plays no part.
3. **Same source as the farmer's list.** The farmer's `GET /farmers/me/diary/taxonomy` (BR-42a) reads the same two tables and shows only the active rows of active categories. So a type an admin adds through BR-45 is in this list at once and, while active, in the farmer's New Entry; a type retired through BR-45 stays here with `isActive: false` and leaves the farmer's list.
4. **Same permission as the writes.** `admin.diary_taxonomy.manage` (Super Admin and Tohfa Admin `all`; every other role `none`). A Farmer or Customer, and the other admin roles, get 403 from `requirePermission` before any handler logic. The list is global, not zone- or warehouse-scoped: the taxonomy is not farmer data.
5. **Additive over BR-146.** `GET /admin/diary/categories` already existed (BR-146: flat `items` with a `subActivityCount`, and the summary counts). Those fields are kept unchanged beside `categories`, so nothing that read them breaks. The response is strict: no other field is sent.
6. **No N+1.** Two flat reads (categories, sub-activities) folded into the nesting in memory, however many categories exist.

**Failure mode if unenforced.** The admin cannot see which activity types farmers already have, so they add duplicates or cannot retire the right one; a retired type vanishes from the admin screen while old entries still show it; a Farmer or Customer reads the admin list; or the list costs one query per category.

**Test contract.** (`apps/api/src/modules/farm-diary/farm-diary.test.ts`, `apps/api/src/modules/farm-diary/farm-diary.taxonomy.db.test.ts`, `apps/api/src/rbac/rbac.test.ts`)
- `BR-256a` Every category is listed with its nested sub-activities, inactive ones included, ordered by `sortOrder` then `key` (a tie on `sortOrder` is broken by key, against the name order, and the farmer taxonomy lists the active rows in the same order); every sub-activity appears exactly once under its own category; the seeded farmer-facing categories are present.
- `BR-256b` A category with no sub-activities lists an empty `subActivities` array.
- `BR-256c` A category and sub-activity created through the BR-45 admin service appear in the admin list at once, and in the farmer taxonomy while active.
- `BR-256d` A deactivated sub-activity and a deactivated category are in the admin list with `isActive: false` and absent from the farmer taxonomy.
- `BR-256e` A Farmer and a Customer get 403 over HTTP (no token is 401), Super Admin and Tohfa Admin get 200; reading writes no audit row; `rbac.test.ts` pins the grant of `admin.diary_taxonomy.manage` for all seven roles.
- `BR-256f` The response validates against the strict zod schema (an extra key on a category or sub-activity is rejected), and the repo reads the whole taxonomy in two queries.

**Extended 2026-12-08 by BR-258.** Each sub-activity in this list (and in the farmer's `GET /farmers/me/diary/taxonomy`) also carries `cropIds`, read in one extra query.

### BR-257 — The admin crop form is the crop-type master record: botanical and growing fields, and growth stages that become the crop's own milestone template

| | |
|---|---|
| **Source** | Owner request 2026-12-08 (the admin Crop Data "Add / Edit Crop Type" screen is replaced by the Crops tab of the admin Farm Records "Add record" design, `docs/antigravity/08a-farm-records-fields.md` section 5; the seven growth stages are the farmer's milestone data); extends the crop taxonomy of BR-150 and the milestone templates of BR-57 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/crops/` (`crops.admin.routes.ts`, `crops.schema.ts`, `cropTaxonomyAdminService`, `cropsRepo`) and `db/migrations/0222_crop_master_botanical_growing_fields.sql`. Permission `admin.crop_taxonomy.manage` (unchanged; no new code in `docs/rbac.json`). Audit rows as BR-150 |
| **Scope** | Track 1 |

**Rule.**
1. **New fields.** `POST /admin/crop-master` and `PATCH /admin/crop-master/{id}` accept `family`, `classification`, `variety` (text, 1-120), `suitableZones`, `suitableSoils` (up to 20 labels of 1-80 characters each) and `notes` (text, up to 2000), all optional on create and nullable on update (null clears). They are stored in new nullable `crop_master` columns (`family`, `classification`, `variety`, `suitable_zones`, `suitable_soils`, `notes`). Every field that existed keeps its meaning (`botanicalName` is the Scientific Name, `durationDays` the expected harvest days, `gradeSystem` the chosen grades joined as text; `seasonMonths` is computed from the Suitable Season by the app and stored as sent).
2. **Growth stages.** Both bodies accept `growthStages`: up to seven `{stageCode, days}` objects, `stageCode` one of `seeding, germination, vegetative, flowering, fruit_setting, ripening, harvest` at most once each, `days` a whole number 0 to 3650 (the days spent IN that stage). A duplicate code, an unknown code, a negative, fractional or over-limit day count, an extra key or more than seven entries is 422 `VALIDATION_FAILED`. **Extended 2026-12-08 by BR-264**: this legacy shape is still accepted unchanged, and the bodies also accept BR-264's named stages `{name, nameTa?, days}` (up to 20, in the order sent; never mixed with this shape).
3. **They are the crop's own milestone template.** Only stages with `days` above 0 are written, in the fixed order above whatever order the client sent, to `crop_milestone_templates` for that crop: `stage_code` `STAGE_SEEDING`, `STAGE_GERMINATION`, `STAGE_VEGETATIVE`, `STAGE_FLOWERING`, `STAGE_FRUIT_SETTING`, `STAGE_RIPENING`, `STAGE_HARVEST` (the `STAGE_` convention of the universal templates), `stage_name` the readable name (Seeding, Germination, Vegetative, Flowering, Fruit-setting, Ripening, Harvest), `sequence_order` 1 to n, and `expected_days_after_planting` the CUMULATIVE sum of the stage days up to and including that stage. By BR-57b a crop with templates of its own gets only those stages when its milestones are initialised; the universal templates remain the fallback. **Extended 2026-12-08 by BR-264**: for the legacy shape this is unchanged (fixed order, these codes and names, `stage_name_ta` NULL); for named stages the rows follow the order sent and the code is derived from the name.
4. **Update semantics.** On `PATCH`, `growthStages` absent or `null` leaves the template alone; an array REPLACES it (stages that stay keep their template row, stages that went are deleted); an empty array removes the crop's own template, so the universal one applies again. A template-only edit stamps `updatedAt`.
5. **Atomic and audited.** The crop write, the template write and the audit row are one transaction: a failure in any of them leaves no crop change, no template change and no audit row. The audit row carries the growth stages (before and after).
6. **Existing farm crops are not rewritten.** Replacing a template never inserts, updates or deletes a `farm_crop_milestones` row. Milestones a farmer's crop already has keep their stage, status and dates; a milestone pointing at a stage that was dropped loses only its `template_id` link (the foreign key's `ON DELETE SET NULL`), nothing else. A farm crop whose milestones have not been initialised yet is initialised from whatever template the crop has at that moment (BR-57b).
7. **Admin responses only.** The admin endpoints (`GET`, `POST`, `PATCH /admin/crop-master`) additionally return `family`, `classification`, `variety`, `suitableZones`, `suitableSoils`, `notes` (null when unset) and `growthStages: [{stageCode, days}]`, rebuilt from the crop's own template (the days of a stage are the difference of consecutive cumulative offsets; `[]` when the crop has no own template, never the universal stages). `GET /farmers/me/crop-master` is unchanged: its SELECT, its response and its allow-list do not carry any of them (BR-150, BR-16 doctrine). **Extended 2026-12-08 by BR-264**: each item is now `{stageCode, name, nameTa, days}` (`stageCode` null for a stage that is not one of the seven), EVERY own template row is reported, and the admin responses also carry `growthPatternKey`; the farmer list still carries none of it.
9. **The slug is derived (BR-257k, 2026-12-08).** The admin form has no "Crop Code" field: the visible code `CRP-nnn` is generated by the server (BR-150), so `slug` on `POST /admin/crop-master` is OPTIONAL. Absent, the server derives it from `name` in the create transaction: lowercase letters, digits and `-` (diacritics folded, other runs collapsed to one `-`, at most 70 characters before the suffix), `crop` when the name has no Latin letter or digit (never `CRP`, which would look like the display code), then the first free of `base`, `base-2`, `base-3` ... checked against EVERY crop including soft-deleted ones (the unique constraint covers them). If a concurrent create takes the chosen slug first, the unique constraint rejects ours, that transaction rolls back and a new one re-picks, at most 5 attempts, then 409 `CONFLICT`. An explicit `slug` (existing API clients, seeds) is stored as sent and a taken one is 409 `CONFLICT`, not retried. `PATCH` never changes a slug.
8. **Not in scope.** The crop image and document upload of the design have no endpoint and are not stored. **Superseded for the image by BR-263 (2026-12-08)**: the crop image is now stored and served; the document upload was dropped from the form.

**Failure mode if unenforced.** A crop's stages and its milestone template drift apart, so a farmer sees stages the admin never set; a half-written template (the crop saved, its stages not) misleads BR-57b; editing a template rewrites the milestones farmers have already worked through; the new admin-only fields leak into the farmer's crop picker.

**Test contract.** (`apps/api/src/modules/crops/crops.growth-stages.test.ts`, `apps/api/src/modules/crops/crops.growth-stages.db.test.ts`)
- `BR-257a` Create with every new field stores and returns them; a crop created without them returns nulls and `growthStages: []`; the response satisfies the admin schema.
- `BR-257b` `growthStages` become template rows with the right codes, names, order and cumulative offsets; zero-day stages are skipped and the rest close up; the universal templates are untouched.
- `BR-257c` Update replaces the template; `null` or absent leaves it; `[]` removes it and a crop planted afterwards is initialised from the universal template (BR-57b prefers the crop's own while it has them); a template-only edit stamps `updatedAt`.
- `BR-257d` The template write rolls back with the crop write (create and update), the old template survives a failed update, and a failed write leaves no audit row.
- `BR-257e` Replacing a template leaves existing `farm_crop_milestones` rows unchanged (identical when the stages stay; for a dropped stage only `template_id` is cleared); the audit row records the growth stages.
- `BR-257f` Responses (create, update, list) carry per-stage days rebuilt from the cumulative offsets, `[]` for a crop with no own template, and ignore a template row that is not one of the seven stages; the list reads every crop's template in one query. **Superseded 2026-12-08 by BR-264** for the "ignore" part: such a row is now reported with `stageCode: null` (the test asserts that), and every item carries `name` / `nameTa`.
- `BR-257g` `GET /farmers/me/crop-master` carries none of the new fields (exact key list), even for a crop that has them, and the farmer path never reads the admin shape or the templates.
- `BR-257h` A Farmer and a Customer get 403 on the list, create and update routes; Super Admin and Tohfa Admin pass.
- `BR-257i` A duplicate stage, an unknown stage code, negative, fractional or over-limit days, an extra key, more than seven stages, or an over-long new text field is 422 `VALIDATION_FAILED` and writes nothing. **Extended 2026-12-08 by BR-264**: "more than seven" applies to the legacy `{stageCode, days}` shape only; the named shape allows up to 20 (`BR-264d`).
- `BR-257j` `slug` is optional on create (a body with none validates; an explicit one is still validated; `code` cannot be sent). (`crops.slug.test.ts`)
- `BR-257k` The derived slug is lowercase letters, digits and `-`; a long name leaves room for the suffix; a name with no Latin letter gets `crop`; create with no slug returns the crop with the derived slug and a `CRP-nnn` code; two crops with the same name get `-2`, `-3`; a soft-deleted crop's slug is skipped. (`crops.slug.test.ts`, `crops.slug.db.test.ts`)
- `BR-257l` An explicit slug still works, and a duplicate of it is 409 `CONFLICT`. (`crops.slug.test.ts`, `crops.slug.db.test.ts`)
- `BR-257m` Losing the unique-constraint race on a derived slug retries with the next free suffix; the retry is bounded and ends in 409; an explicit slug is not retried. (`crops.slug.test.ts`)

### BR-258 — A diary activity may be limited to crop types; an admin creates a category and its activities in one operation

| | |
|---|---|
| **Source** | Owner request 2026-12-08 (the admin "add activity" form defines a category and one or more activities at once, each optionally linked to crops; farmers see them as the New Entry dropdown options). Extends the taxonomy of BR-45, the lists of BR-256 and the entry validation of BR-42 |
| **Status** | DERIVED |
| **Layer** | Server-side, `apps/api/src/modules/farm-diary/` (`farm-diary.admin.routes.ts` `POST /admin/diary/activities`, `diaryTaxonomyAdminService.createActivities`, the entry create/edit paths of `farm-diary.service.ts`, `farmDiaryRepo`), and `db/migrations/0224_diary_sub_activity_crops.sql`. Permission `admin.diary_taxonomy.manage` (unchanged; no new code in `docs/rbac.json`). Audit rows as BR-45 |
| **Scope** | Track 1 |

**Rule.**
1. **Crop links.** `diary_sub_activity_crops (sub_activity_key, crop_master_id)` links an activity to crop types. An activity with NO links is available for ALL crops (every activity that existed before keeps working; no backfill). An activity WITH links is available only for those crops.
2. **One operation.** `POST /admin/diary/activities` takes `category {name, nameTa?, key?}`, `activities [{name, nameTa?}]` (1 to 20) and `cropIds` (0 to 50, default `[]`) and, in ONE transaction:
   - **Category.** `key` given: that existing category (unknown is 422 `VALIDATION_FAILED` naming `body.category.key`). Otherwise the existing category with the same name, compared case- and whitespace-insensitively. Otherwise a new active category: key = slug of the name (lowercase letters and digits joined by `_`, at most 40 characters, numbered `_2`, `_3`... if another category already owns it), `sort_order` after the last category. An existing category is used as it is (name, icon, order and active flag unchanged). The response says `created: true|false`.
   - **Activities.** Each one a new active sub-activity of that category, key `<categoryKey>.<slug of its name>` (at most 80 characters), `sort_order` after the category's last one, in request order. A name with no Latin letter or digit (no slug) is 422.
   - **Duplicates.** An activity whose key already exists, whose name already exists in the category (case- and whitespace-insensitive), or that is repeated in the request is 409 `CONFLICT` (the BR-45 sub-activity create's code) and NOTHING is saved, not even a new category.
   - **Links.** Every `cropIds` entry must be a live (`deleted_at IS NULL`) `crop_master` row, else 422 `VALIDATION_FAILED` naming `body.cropIds` and nothing is saved. Duplicates collapse. The same crop set is linked to every activity of the request.
   - **Audit.** One `audit_log` row per row created (`diary_taxonomy.category.create` when the category is new, `diary_taxonomy.sub_activity.create` per activity with its `cropIds`), on the same transaction: a rollback leaves none.
3. **Lists.** Every sub-activity in `GET /admin/diary/categories` (BR-256) and `GET /farmers/me/diary/taxonomy` carries `cropIds` (ascending; `[]` = all crops), read in one extra query, never one per row. The farmer list stays active-rows-only and gains no other field.
4. **Enforcement.** Creating a diary entry (farmer's own, BR-42, and an admin's on-behalf create, BR-231/BR-237) with an activity whose links do not include the entry's crop (`farm_crops.crop_id` of the resolved GROWING crop) is 422 `VALIDATION_FAILED` with `errors["body.subActivityKey"]`, and nothing is written. Editing an entry (farmer or admin) to a different `subActivityKey` is checked the same way against the entry's crop. Activities without links accept every crop.
5. **Editing links (extension 2026-12-08).** `PATCH /admin/diary/sub-activities/{key}` accepts `cropIds` (0 to 50 uuids). When present it REPLACES the activity's whole link set (duplicates collapse; `[]` removes every link, making the activity available for every crop); when omitted the links are untouched. It is validated like the create (every id a live `crop_master` row, else 422 naming `body.cropIds`, and neither the name/flags nor the links change) and applied in the SAME transaction as the other fields, with the one BR-45 `diary_taxonomy.sub_activity.update` audit row recording the `cropIds` before and after. `POST /admin/diary/categories/{categoryKey}/sub-activities` accepts the same optional `cropIds` (omitted = `[]`), validated and linked in the same transaction, so an admin can add an activity to an existing category with its crops. Both responses carry the current `cropIds`. Enforcement (item 4) reads the links live, so a change takes effect for the very next entry create or edit.
6. **Not in scope.** Entries filed before a link was added or changed (they are not re-validated).
7. **Seeded display names (extension 2026-12-09, owner design).** The 12 seeded categories carry the SHORT names of the farmer app's New Entry Step 2 tiles, by key: `land_prep` Land Prep, `sowing_planting` Sowing, `nutrient_mgmt` Nutrients, `water_mgmt` Water Mgmt, `weed_mgmt` Weed Mgmt, `pest_mgmt` Pest Mgmt, `crop_care` Crop Care, `monitoring` Monitoring, `harvesting` Harvesting, `post_harvest` Post-Harvest, `farm_maintenance` Maintenance, `livestock` Livestock. Set by `db/migrations/0233_diary_category_short_names.sql` and `db/seed/001_reference.sql`. The migration renames a row only while its name still equals the old seeded long name, so a name an admin already edited (BR-45) is kept; keys, icons, order, active flags, Tamil names and sub-activities are unchanged. Names are display data only: every lookup (entries, `diaryActivityFields`, the app) is by key.
8. **FARM categories (BR-271, 2026-12-09).** Crop links are meaningful only for a CROP category: `cropIds` with any id on an activity of a FARM category (create, `PATCH`, `POST /admin/diary/activities`) is 422 `VALIDATION_FAILED` naming `body.cropIds` and nothing is saved; `[]` or omitted is accepted. A FARM entry has no crop, so item 4 never applies to it.

**Failure mode if unenforced.** A farmer logs an activity that makes no sense for the crop (an activity meant only for one crop shows up and is accepted for every crop); the admin form half-saves (a category with only some of its activities, or activities without their crop links) and leaves duplicates behind; a link to a deleted or invented crop sits in the table; or the taxonomy lists cost one query per activity.

**Test contract.** (`apps/api/src/modules/farm-diary/farm-diary.test.ts`, `apps/api/src/modules/farm-diary/farm-diary.activities.db.test.ts`, `apps/api/src/modules/farm-diary/farm-diary.category-names.db.test.ts`, `apps/api/src/rbac/rbac.test.ts`)
- `BR-258a` A new category and two activities are created in one call: slug keys, sort orders after the last, active, `created: true`; a slug owned by another category gets a numbered key.
- `BR-258b` An existing category is reused by case/space-insensitive name and by key (`created: false`), its activities placed after its last; an unknown key is 422 and saves nothing.
- `BR-258c` A duplicate activity (existing key, existing name in another case, repeat in the request) is 409 and nothing is saved, including a newly named category.
- `BR-258d` Crop links are stored for every activity and returned as `cropIds`; an unknown or deleted crop id is 422 naming `body.cropIds` and nothing is saved.
- `BR-258e` The admin list and the farmer taxonomy return `cropIds`; an unlinked activity has `[]`.
- `BR-258f` A farmer diary entry on a linked activity is refused for another crop (422 naming `body.subActivityKey`, nothing written) and accepted for the linked crop; an unlinked activity is accepted for every crop; the admin on-behalf create and an edit onto a linked activity get the same check.
- `BR-258g` The audit rows are written in the same transaction; a failure after the writes leaves no category, activity, link or audit row.
- `BR-258h` A Farmer and a Customer get 403 (no token 401); Farmer Admin and the warehouse admins get 403; Super Admin and Tohfa Admin pass.
- `BR-258i` The farmer taxonomy exposes exactly the earlier fields plus `cropIds`.
- `BR-258j` `PATCH` with `cropIds` replaces the link set (`[]` clears; omitted leaves it), in one transaction with the name change; the response and the single audit row carry `cropIds` (before/after); an unknown or deleted id is 422 naming `body.cropIds` and changes nothing.
- `BR-258k` `POST .../sub-activities` with optional `cropIds` links them in the same transaction and returns them (`[]` when omitted); an unknown or deleted id is 422 and creates nothing.
- `BR-258l` Changing an activity's `cropIds` changes what a farmer diary entry is allowed: 422 for a crop no longer linked, accepted for a newly linked crop, accepted for every crop once cleared (create and edit).
- `BR-258m` After migrations and the reference seed, the 12 seeded categories carry exactly the short names of item 7 (keys, order and icons unchanged).
- `BR-258n` Migration 0233 renames only a category still carrying its old seeded name, keeps an admin-edited name, is idempotent, touches no other column or sub-activity, and its Down restores only the rows it renamed.

### BR-259 — A farmer's own profile photo is private, EXIF-stripped and never reaches a customer

| | |
|---|---|
| **Source** | Derived rule (farmer mobile Personal Details, added 2026-12-07). Extends BR-16, BR-36; mirrors BR-204's upload-ownership check |
| **Status** | DERIVED — implementer defaults, owner may overturn (see rule items 3 and 5) |
| **Layer** | `apps/api/src/modules/farmer-applications/` (`PATCH`/`GET /farmers/me`), `uploads.service.ts` signing, migration `0214` (`farmers.photo_key`) |
| **Scope** | Track 1 |

**Rule.**
1. `PATCH /farmers/me` (`farmer.profile.edit_own`) accepts `photoUploadId`: a uuid sets the photo, `null` removes it, absence leaves it unchanged.
2. The upload must be one the caller signed themselves (`uploads.uploaded_by` = caller) with purpose `PROFILE_PHOTO`, and its bytes must be in storage. Anything else — unknown id, another user's upload, another purpose, not yet uploaded, bytes that are not a JPEG/PNG/WebP image — is 422 `VALIDATION_FAILED` and nothing is written.
3. Allowed types are the signing allow-list's images (JPEG, PNG, WebP); the size limit is the signing limit (25 MiB). No profile-photo-specific limit exists yet; the app downscales before upload.
4. Before the key is stored the server re-encodes the bytes without EXIF/GPS (`processAndSanitizeImage`, BR-16), even though the local upload route already did, because a real provider's direct PUT never passes through the API.
5. The photo is private: `farmers.photo_key` is never returned. The farmer's own `GET`/`PATCH /farmers/me` carry `photoUrl`, a signed read URL that expires after 15 minutes. A farmer's `PROFILE_PHOTO` upload is recorded `is_public = false`.
6. No customer-facing response (catalog, orders, invoices, support) may carry a farmer photo key or URL (BR-16). The catalog serializer is an allow-list, so this holds by construction; a regression test pins it.

**Failure mode if unenforced.** A farmer's face, possibly photographed on the farm with GPS in its EXIF, becomes a permanent public link or leaks into the customer app — the farm-identity breach BR-16 forbids — or a farmer attaches someone else's upload as their photo.

**Test contract.** `apps/api/src/modules/farmer-applications/farmer-profile-photo.test.ts` (`BR-259a`..`BR-259f`), `apps/api/src/modules/catalog/catalog.test.ts` (`BR-259g`).
- `BR-259a` `GET /farmers/me` returns `photoUrl` as a short-lived signed URL (never the key), or `null`.
- `BR-259b` An upload that is unknown, another user's, another purpose or not yet uploaded is 422 and writes nothing.
- `BR-259c` An accepted photo is re-sanitised; the stored bytes carry no EXIF/GPS.
- `BR-259d` `photoUploadId: null` removes the photo; omitting it leaves the photo unchanged.
- `BR-259e` The PATCH body accepts only a uuid or `null` for `photoUploadId`.
- `BR-259f` A farmer's `PROFILE_PHOTO` upload is recorded non-public.
- `BR-259g` A farmer photo key/URL on a catalog row never reaches the customer serializer.

### BR-260 — A soil test's attached lab report is read only by its own farmer, through a short-lived signed URL

| | |
|---|---|
| **Source** | Derived rule (farmer mobile Profile → Soil Test → History "Preview", added 2026-12-07). Extends BR-36, BR-54c; mirrors `GET /farmers/me/certifications/{id}/document` |
| **Status** | DERIVED — implementer default, owner may overturn |
| **Layer** | `apps/api/src/modules/soil/` (`GET /farms/{farmId}/plots/{plotId}/soil-tests/{testId}/report`), `farmer.soil.manage_own` |
| **Scope** | Track 1 |

**Rule.**
1. A soil test's `labReportUploadId` (purpose `SOIL_TEST_REPORT`) is a private upload; the id is never readable on its own. The farmer reads the file through `GET .../soil-tests/{testId}/report`, which returns `{ readUrl, expiresAt }`: a signed read URL that expires 15 minutes after issue (BR-54c), sent with `Cache-Control: no-store`. The storage key is never returned.
2. Another farmer's farm/plot, a test on another plot, an unknown test, and a test with no attached report are all 404, never 403 (BR-36).
3. The upload is signed only when it still exists (not deleted) and the caller uploaded it (`uploads.uploaded_by`); otherwise 404. `POST .../soil-tests` already refuses a foreign upload id; the read path re-checks rather than trusting the stored row.
4. The signed URL's path keeps the stored file's extension, so the app decides image-vs-PDF from the URL (`documentKind`) without a second request.

**Failure mode if unenforced.** A farmer cannot open the lab report they uploaded (the reported bug), or — if the key were returned or signed without the ownership check — a soil test row could be pointed at someone else's file and used to read it.

**Test contract.** `apps/api/src/modules/soil/soil.test.ts` (`BR-260a`..`BR-260e`); app side `apps/mobile/src/roles/farmer/tests/soil_report_preview.test.ts`.
- `BR-260a` The own attached report returns a short-lived signed read URL, never the bare key.
- `BR-260b` A test with no attached report is 404.
- `BR-260c` Another farmer's plot, a test on another plot and an unknown test id all 404, never 403.
- `BR-260d` An attached upload the caller did not sign, or a deleted one, is never signed (404).
- `BR-260e` The signed URL keeps the stored file extension.

### BR-261 — Active admin crops with no sellable stock are listed as "Coming soon" (owner wording change 2026-12-15; the `RESTOCKING_SOON` availability value is unchanged) and are never purchasable

| | |
|---|---|
| **Source** | Owner request 2026-12-07 ("show the crop data type added in super admin ... like restore the stock soon"). Extends BR-16, BR-24, BR-181, BR-202; amends the "not listed / detail 404" clause of `BR-100a` |
| **Status** | DERIVED — implementer defaults (which crops, price display, ordering) are owner-overturnable |
| **Layer** | `apps/api/src/modules/catalog/` (list, search, detail, curated home rails), cart (existing BR-12c / BR-100b refusals); customer app `roles/customer/utils/productAvailability.ts` |
| **Scope** | Track 1 |

**Rule.**
1. Every catalog `Product` carries `availability`: `IN_STOCK` for a (crop, grade) row with effective ONLINE stock (BR-24, BR-100, unchanged), or `RESTOCKING_SOON` for a `crop_master` crop the Super Admin manages (`admin.crop_taxonomy.manage`) that has **no** effective ONLINE stock in the request's scope (warehouse / category / search term).
2. A crop is eligible for `RESTOCKING_SOON` only when it is active (`is_active`, not deleted), its category is active, and it is not flagged `isUnsalable` (BR-181). A crop with stock is never also returned as `RESTOCKING_SOON`.
3. A `RESTOCKING_SOON` product has `grade` null, `pricePerKg` null (no stock means no sale price to quote; the retail price can change before restock, so none is shown), `availableQty` `0.000`, `compareAtPrice` and `discountPercent` null, `warehouseIds` empty and the detail's `variants` empty. Crop-level display metadata (BR-181: name, photo icon, taste notes, season, region, flags, rating) is shown as for any product.
4. `GET /catalog/products` and `GET /catalog/search` list `IN_STOCK` items first (in the requested sort), then `RESTOCKING_SOON` items by name, within the same `limit`. Restocking items fill only a page that has no further in-stock rows (`hasMore` false); a `grade` filter returns `IN_STOCK` only. `GET /catalog/products/{id}` of such a crop is 200 with `availability: RESTOCKING_SOON` instead of 404; an unknown, inactive, deleted or unsalable crop stays 404. `featured` on the home stays `IN_STOCK` only; curated rails (BR-152) may show restocking items.
5. Not purchasable, enforced server-side: a cart add for a crop with no ONLINE stock is refused by the existing cart path (404 `NOT_FOUND` when no retail price exists for the grade, else 409 `STOCK_UNAVAILABLE`, nothing reserved; BR-12c / BR-100b), so no cart line and no order can carry it. No new error code.
6. BR-16 holds: the `RESTOCKING_SOON` row is built from `crop_master` and `categories` only (never a listing, batch, farm or farmer table) and serialized through the same positive allow-list as every Product.

**Failure mode if unenforced.** Customers see an empty shop until farmers list (the reported problem), or a restocking item shows a fabricated price (the old `50.00` fallback) or a buy button, or the "coming soon" query joins farm data and leaks the source farm.

**Test contract.** `apps/api/src/modules/catalog/catalog.restocking.test.ts` (`BR-261a`..`BR-261f`); `BR-100a` in `apps/api/src/modules/allocations/shelfAvailability.db.test.ts` (now reads the emptied product as `RESTOCKING_SOON`); app side `apps/mobile/src/roles/customer/tests/br-261.test.ts`.
- `BR-261a` A list whose in-stock rows end before `limit` appends eligible crops with no stock as `RESTOCKING_SOON`, in-stock first; a crop with stock is not duplicated.
- `BR-261b` A `RESTOCKING_SOON` product has null grade, price, MRP and discount, `0.000` kg, no warehouses, and exactly the allow-listed keys (BR-16).
- `BR-261c` The detail of a crop with no stock is 200 `RESTOCKING_SOON` with no variants; an unknown crop is still 404.
- `BR-261d` Search returns matching restocking crops after the in-stock matches; a `grade` filter or a full in-stock page returns no restocking items.
- `BR-261e` A cart add for a crop with no ONLINE stock is refused (409 `STOCK_UNAVAILABLE`) and reserves nothing.
- `BR-261f` (app) `isPurchasable` is false for `RESTOCKING_SOON` (and for coming-soon / unsalable / zero stock); the label key is the restocking-soon string; sort puts `IN_STOCK` first.

---

### BR-262 — A FARMER + CUSTOMER account switches between the farmer and customer app; a session keeps the role it was issued for

| | |
|---|---|
| **Source** | Owner request 2026-12-08 ("Switch account" in farmer and customer Settings; login through the farmer or customer entry must open that side). Extends BR-135 (one account may hold FARMER + CUSTOMER), BR-16 (customer side is farm-anonymous), BR-153 (customer OTP sign-in) |
| **Status** | DERIVED — awaiting owner sign-off (endpoint, permission, error code, refresh binding) |
| **Layer** | Server: `apps/api/src/modules/auth/` (`POST /auth/switch-role`, `authService.switchRole`, refresh/login/OAuth/customer-OTP role binding via the signed refresh-token `roleCode` claim in `apps/api/src/auth/jwt.ts`); `docs/rbac.json` `auth.session.switch_role_own`. Mobile: `apps/mobile/src/shell/auth/switchAccount.ts`, farmer `SettingsScreen`, customer `CustomerAccountSettingsScreen`, routing in `roles/farmer/App.tsx` |
| **Scope** | Track 1 |

**Rule.**
1. `POST /auth/switch-role { roleCode: FARMER | CUSTOMER }` requires a signed-in session whose role holds `auth.session.switch_role_own` (FARMER, CUSTOMER) and whose session row is live. The account must hold `roleCode`: a live `user_roles` row (an account with no role rows falls back to its `user_type`, as sign-in always did), and for FARMER also a live `farmers` row. Otherwise 403 `ROLE_NOT_HELD` and nothing changes. The client's request only selects; it never grants.
2. On success, in one transaction: a new session and token pair carrying `roleCode` alone (CUSTOMER: `customerId`, never a `farmerId`; FARMER: `farmerId`, no `customerId`), the calling session and its whole refresh-token family revoked (`ROLE_SWITCHED`), and one `auth.session.switch_role` audit row (`after.roleCode`, `after.fromRoles`). Rate-limited like the other auth endpoints.
3. A session narrowed to one role keeps it across `POST /auth/refresh`: a password or OAuth login completed with `roleCode`, the BR-153 customer OTP sign-in (always CUSTOMER) and a switch put the role in the signed refresh token, and refresh re-reads the roles and issues only that one (401 if it is no longer held). Sessions that were not narrowed refresh exactly as before. A login `roleCode` is honoured only for a role the account holds (a role-row set that lacks it is no longer rescued by `user_type`).
4. Mobile: the "Switch account" Settings row is shown only when the account's `/auth/me` roles include both FARMER and CUSTOMER. Switching stores the new tokens, remembers the new side as the entry role (so a cold start reopens it), drops every cached query and per-account store of the old side, and opens the other app's home. Staff/admin sessions are unaffected.

**Failure mode if unenforced.** A customer-entry session silently refreshes into FARMER + CUSTOMER with a `farmerId` (observed before this rule), so the "side" chosen at sign-in is only a client-side convention; a client-side switch would have to re-ask for credentials or trust the client's claimed role; farmer data cached in the farmer app could render in the customer app.

**Test contract.** `apps/api/src/modules/auth/switchRole.test.ts`; `apps/api/src/rbac/rbac.test.ts` (`auth.session.switch_role_own` rows); app side `apps/mobile/src/shell/auth/switchAccount.test.ts`.
- `BR-262` No token is 401; a staff session is 403 `FORBIDDEN`; a `roleCode` other than FARMER/CUSTOMER is 422 and issues nothing.
- `BR-262a` CUSTOMER -> FARMER issues FARMER only with the `farmerId` and no `customerId`; FARMER -> CUSTOMER issues CUSTOMER only with the `customerId` and no `farmerId`.
- `BR-262b` The switched-from refresh token is refused (401), its session is revoked `ROLE_SWITCHED`, and the new refresh token works.
- `BR-262c` A role not held, or FARMER without a live farmers row, is 403 `ROLE_NOT_HELD` and the calling session stays usable.
- `BR-262d` Refresh keeps the bound role: after a switch, after a login with `roleCode`, and after a customer OTP sign-in of a FARMER + CUSTOMER account.
- `BR-262e` One `auth.session.switch_role` audit row naming the new role and the previous roles.
- `BR-262f` (app) `canSwitchAccount` is true only for FARMER + CUSTOMER; `switchTargetFor` gives the other side; the switch stores tokens, remembers the entry, clears caches, and routes to the new side's home; a failed switch changes nothing locally.

### BR-263 — A crop type has one image, uploaded by an admin, served as a signed URL to every role

| | |
|---|---|
| **Source** | Owner request 2026-12-08 (the admin "Add / Edit Crop Type" form's crop image upload, a disabled placeholder until now, must work; the one image is used for the crop type everywhere: admin lists, farmer pickers and cards, customer catalog). Extends BR-150 / BR-257 (crop taxonomy) and BR-16 (farm anonymity, EXIF stripping) |
| **Status** | DERIVED |
| **Layer** | Server-side: `apps/api/src/modules/uploads/` (upload purpose `CROP_IMAGE`, `PURPOSE_SIGN_PERMISSION`, `IMAGE_ONLY_PURPOSES`), `apps/api/src/modules/crops/cropImage.ts` (attach checks + signer), `cropTaxonomyAdminService`, `cropsService.listCropMaster`, `ListingsService.listGrowableCrops`, `CatalogService` / `serializeProduct`; `db/migrations/0227_crop_master_image.sql`. Permissions: `upload.signed_url.create` (route) plus `admin.crop_taxonomy.manage` (unchanged codes) |
| **Scope** | Track 1 |

**Rule.**
1. **Storage.** `crop_master.image_key` (nullable text) holds the storage key of the crop type's ONE image; NULL = no image. Only the key is stored.
2. **Upload.** The image is uploaded with `POST /uploads/sign` purpose `CROP_IMAGE` (key prefix `crop_image/`), then a PUT of the bytes to the signed target. `CROP_IMAGE` accepts only `image/jpeg`, `image/png`, `image/webp` (anything else is 422 `VALIDATION_FAILED` naming `body.contentType`) and the common upload size cap (`UPLOAD_MAX_BYTES`, `@tohfa/shared-types`). Signing a `CROP_IMAGE` additionally needs `admin.crop_taxonomy.manage` (resolved from `docs/rbac.json`), else 403 `FORBIDDEN`; every other purpose is unchanged.
3. **Attach.** `POST /admin/crop-master` accepts optional `imageUploadId` (uuid); `PATCH /admin/crop-master/{id}` accepts `imageUploadId` uuid (set or replace), `null` (remove) or absent (unchanged). The upload must be the CALLER's own (`uploads.uploaded_by`), signed for `CROP_IMAGE`, recorded with an image type, and its bytes must be in storage and sniff as JPEG/PNG/WebP. Otherwise 422 `VALIDATION_FAILED` with `errors["body.imageUploadId"]` and NOTHING is written (no crop, no change, no audit row). An unknown id gets the same answer as another user's upload. Bytes that still carry EXIF/XMP/IPTC are stripped and written back before the key is stored (BR-16; covers a direct-to-storage PUT that never passed the stripping route).
4. **Audit.** The crop write and its one `audit_log` row (`crop_taxonomy.crop_master.create` / `.update`) are one transaction. Before/after carry `imageKey` (the stored key), never the signed URL.
5. **Replace / remove.** Only `image_key` changes. The previous object is NOT deleted synchronously (a rollback never loses a file; an orphan sweep is a later job, not implemented).
6. **Serving.** Every crop-type response carries `imageUrl: string | null`: a short-lived (15-minute) signed read URL minted from the key by the same storage helper as other signed file URLs, or null. The key itself never appears in any response. Caching is the storage read route's (`Cache-Control: private, no-store`) or the provider SAS expiry. Responses: admin `GET/POST/PATCH /admin/crop-master`, farmer `GET /farmers/me/crop-master`, farmer `GET /listings/growable-crops`, customer catalog products (list, search, detail, home featured and sections).
7. **Customer allow-list.** `imageUrl` is added to the catalog serializer's allow-list explicitly, and nothing else: a crop-type image is generic (no farm, farmer, location or GPS; EXIF stripped), so it does not breach BR-16. `crop_image_key` is never copied.
8. **Not in scope.** Farmer and customer screens displaying the image (later phases); deleting replaced objects; farm-crop and order/cart/wishlist shapes (they keep `iconKey` / existing photos). **Farm-crop shape and the farmer crop screens superseded by item 9 (2026-12-10).**
9. **Farm crops (extended 2026-12-10).** Every farm crop response (`FarmCrop`: farmer `GET/POST /farmers/me/plots/{plotId}/crops`, `GET/PATCH /farmers/me/crops/{farmCropId}`, and the admin on-behalf list / create / update) carries `cropImageUrl: string | null`: the crop TYPE's image, signed by the same signer and lifetime as item 6, or null when the crop type has none. `crop_master.image_key` is joined in the SAME query that reads the farm crops (no per-row lookup) and signed in the service by one mapper; the key is never a field. The picture is crop-level, not farm-specific, so it identifies no farm (BR-16); the field is added to the allow-list explicitly. Admin on-behalf audit rows carry neither the key nor the URL (their before/after shape is unchanged). The farmer app shows it on Active Crops cards, the crop detail header and the crop picker, falling back to today's icon when the URL is null or the image fails to load (an expired URL included).
10. **Crop category on the farmer crop lists (extended 2026-12-10, owner request: "the farmer app has no support for crop type: vegetables, fruits...").** The farmer's three crop lists carry the crop TYPE's category as `categorySlug: string | null` and `categoryName: string | null` (`categories.slug` / `categories.name`; null only when the category row is missing): farmer `GET /farmers/me/crop-master` (schema `FarmerCropMaster`), every `FarmCrop` response (item 9's list, so the admin on-behalf farm crop responses carry it too, as they share the shape and mapper), and `GET /listings/growable-crops` (`GrowableCrop`). The category is read with a join in the SAME query as the crops (no per-row lookup) and added to each allow-list explicitly; it is crop-level reference data, so it identifies no farm (BR-16). The admin crop-master shapes do not change; admin on-behalf audit rows do not carry it (their before/after shape is unchanged). No migration: `crop_master.category_id` and `categories` already exist. The farmer app groups and filters by it with one category chip row ("All" plus one chip per category present, ordered Vegetables, Fruits, Spices, Herbs & Greens, Grains, Dry Goods, then any other alphabetically, and "Other" only when a crop has no category) on the New Crop picker, Active Crops (combined with its status tabs) and the Create Listing crop step; the row is hidden when the list holds fewer than two categories (nothing to filter). It shows the category as a muted line on crop rows / cards, beside the chosen crop in the New Crop "Crop" field, and as a small pill under the name on the crop detail header. Labels come from the farmer i18n catalogue by slug (`farmer.cropCategory.<slug>`, English and Tamil; the Tamil labels await native review), falling back to the server `categoryName` for a slug without a key.

**Failure mode if unenforced.** A farmer or customer uploads (or an admin attaches someone else's) picture as a crop type's image; a half-uploaded or non-image file is attached and every role sees a broken image; a storage key (or a permanent URL) leaks, so the file stays reachable forever; a photo carrying a farm's GPS reaches customers (BR-16); a failed save leaves an audit trail claiming a change.

**Test contract.** (`apps/api/src/modules/crops/crops.image.test.ts`, `apps/api/src/modules/crops/crops.image.db.test.ts`, `apps/api/src/modules/catalog/catalog.test.ts`, mobile `apps/mobile/src/roles/admin/tests/cropImageUpload.test.ts`, `addCropType_image.test.tsx`)
- `BR-263a` Create with an own, completed CROP_IMAGE upload stores the key and returns a signed `imageUrl` (never the key); without one, `imageUrl` is null; the audit row carries `imageKey`, not `imageUrl`.
- `BR-263b` Update with a new upload replaces the image; before/after keys audited, `imageKey` in changed fields; the old object is not deleted.
- `BR-263c` `imageUploadId: null` removes it; an update not mentioning the image leaves it.
- `BR-263d` Another user's upload, or an unknown id, is 422 on `body.imageUploadId` and nothing is saved or audited (create and update).
- `BR-263e` An upload signed for another purpose is 422.
- `BR-263f` A signed-but-never-PUT upload, a PDF row or non-image bytes is 422.
- `BR-263g` An image still carrying EXIF is stripped when attached.
- `BR-263h` The admin list, the farmer crop picker and Create Listing growable crops carry the same signed `imageUrl`, never the key.
- `BR-263i` The catalog serializer exposes `imageUrl` from the allow-list (exact key list, BR-16b) and still leaks no farm field or the key.
- `BR-263j` Super/Tohfa Admin sign CROP_IMAGE under `crop_image/`; Farmer, Customer, warehouse admins and Farmer Admin are 403; a PDF is 422 on `body.contentType`.
- `BR-263k..n` (PostgreSQL + HTTP) sign -> PUT -> create -> replace -> remove end to end; the signed URL serves the EXIF-free bytes with `private, no-store` and the bare key path is 404; rejections as above over HTTP; non-admins 403; the catalog and growable-crops SQL run against the migrated schema.
- `BR-263o` (`crops.farm-crop-image.test.ts`) Farmer list / detail / create / update and admin on-behalf list / create / update farm crop responses carry `cropImageUrl` signed from the crop type's key, null without one; exactly the `farmCropResponse` keys, never the key; admin audit rows carry neither key nor URL.
- `BR-263p` (`crops.farm-crop-image.db.test.ts`, PostgreSQL + HTTP) `GET /farmers/me/plots/{plotId}/crops` answers a signed `cropImageUrl` for a planting of an imaged crop type and null for one without; no key field.
- `BR-263q` (`crops.crop-category.test.ts`) The farmer crop-master picker, farmer list / detail / create / update and admin on-behalf farm crops, and Create Listing growable crops carry `categorySlug` / `categoryName` (null when the record has none, never undefined); exact allow-list keys; the admin crop-master schema has neither field.
- `BR-263r` (`crops.crop-category.db.test.ts`, PostgreSQL + HTTP) `GET /farmers/me/crop-master`, `GET /farmers/me/plots/{plotId}/crops` (+ crop detail) and `GET /listings/growable-crops` answer the right category for an imaged crop type and for a crop type in another category.
- `BR-263s` (mobile `apps/mobile/src/roles/farmer/tests/crop_category_*.test.ts(x)`) The category helper orders and filters (known order, unknown category alphabetically, "Other" only when needed, none); the chip row filters the New Crop picker, Active Crops and the Create Listing crop step, together with their existing search / filters; rows and the crop detail show the category line; Tamil labels; fallback to `categoryName`; the API DTOs carry the two fields.

### BR-264 — A crop's growth stages are picked from a growth pattern and then edited freely; the result is the crop's own milestone template

| | |
|---|---|
| **Source** | Owner decision 2026-12-08 (crop milestones are no longer a fixed list of seven stages: the admin crop form picks a growth pattern that pre-fills the stages, then the admin renames, re-days, removes, adds and reorders them). Extends BR-257 (and supersedes parts of it, marked there), BR-57b and BR-254 |
| **Status** | DERIVED |
| **Layer** | Server-side: `apps/api/src/modules/crops/` (`growthStageKey.ts`, `crops.schema.ts`, `cropTaxonomyAdminService` incl. `listGrowthPatterns`, `cropsRepo.listGrowthPatterns` / `isActiveGrowthPattern` / `replaceOwnMilestoneTemplate`, `crops.admin.routes.ts` `GET /admin/crop-growth-patterns`), `apps/api/src/modules/crop-milestones/` (`stageNameTa`), `db/migrations/0228_crop_growth_patterns.sql`. Permission `admin.crop_taxonomy.manage` (unchanged; no new code in `docs/rbac.json`). Audit rows as BR-150 / BR-257 |
| **Scope** | Track 1 |

**Rule.**
1. **Growth patterns are reference data.** `crop_growth_patterns (key, name, name_ta, sort_order, is_active)` and `crop_growth_pattern_stages (pattern_key, sort_order, name, name_ta)`, seeded by migration 0228: `root_bulb`, `tuber`, `leaf_head`, `cut_greens`, `pods`, `short_fruiting_cereal`, `perennial_tree`, `standard` (the seven BR-257 stages). `GET /admin/crop-growth-patterns` returns every ACTIVE pattern ordered by `sortOrder`, each with its stages in order (`{ items: [{ key, name, nameTa, sortOrder, stages: [{ name, nameTa, sortOrder }] }] }`, strict), read in two queries. A pattern is a PREFILL only: nothing references its stages after a crop is saved.
2. **The crop's template is edited freely.** `POST` / `PATCH /admin/crop-master` accept `growthStages` as named items `{name, nameTa?, days}`: written to `crop_milestone_templates` for that crop in the ORDER SENT, a 0-day stage dropped and the rest closing up, `sequence_order` 1..n, `expected_days_after_planting` cumulative, `stage_name` = name, `stage_name_ta` = nameTa (or NULL). Update semantics are BR-257 item 4 (null/absent leaves the template; an array replaces it; `[]` removes it).
3. **Stage codes are derived from names.** `STAGE_` + the name folded (NFKD, combining marks removed), upper-cased, every run of characters other than A-Z/0-9 turned into one `_`, `_` trimmed, at most 60 characters; a name with no Latin letter or digit gets `STAGE_X` + the first 8 lower-case hex characters of the SHA-256 of the lower-cased, whitespace-collapsed name. So the seven standard names keep their legacy codes (`Seeding` -> `STAGE_SEEDING`, `Fruit setting` and `Fruit-setting` -> `STAGE_FRUIT_SETTING`), and re-saving a legacy crop through the named shape keeps the same template rows (same ids; farm milestones keep `template_id`). **Rename semantics:** renaming a stage changes its code, so its old template row is deleted and a new one inserted; a farmer's existing milestone for it keeps its own copied name, status and dates and only loses `template_id` (the BR-257e behaviour of a dropped stage). Reordering or re-daying a stage that keeps its name keeps its row.
4. **The legacy shape is still accepted** exactly as BR-257 items 2-3 (`{stageCode, days}`, at most seven, fixed order, BR-257's names, `stage_name_ta` NULL). One list is either all legacy or all named.
5. **Validation (422 `VALIDATION_FAILED`, keyed under `body.growthStages`, nothing written).** At most 20 named items; a name is trimmed with inner whitespace collapsed and must then be 1-80 characters; `nameTa` 1-80 (trimmed) or null; `days` a whole number 0-3650 (a perennial's first harvest can take months or years); no two names equal ignoring case; no two names deriving the same code; no extra keys; no mixing of shapes.
6. **First and last are by sort order.** BR-254's first / last milestone is the lowest / highest `sequence_order` of the crop's own milestone set, regardless of stage code, so a crop with custom stages starts (`PLANNED` -> `GROWING`) and finishes (`GROWING` -> `HARVESTED`) and undoes exactly as BR-254 says.
7. **`growthPatternKey` is display only.** `crop_master.growth_pattern_key` (nullable, FK `ON DELETE SET NULL`) records the pattern the admin last picked; the template rows are the truth. `POST` accepts it optionally, `PATCH` accepts a key, `null` (clears) or absent (leaves). It must be an existing, ACTIVE pattern, else 422 `VALIDATION_FAILED` with `errors["body.growthPatternKey"]` and nothing is written (no crop, no template, no audit row). Admin responses carry `growthPatternKey` (null when none); `GET /farmers/me/crop-master` carries neither it nor the stages (BR-257g).
8. **Responses.** Admin `growthStages` items are `{stageCode, name, nameTa, days}` for EVERY own template row in sequence order; `stageCode` is the legacy lowercase code when the row's code is `STAGE_<one of the seven>`, else null (supersedes BR-257f's "ignore").
9. **Farmer milestones carry `stageNameTa`.** `farm_crop_milestones.stage_name_ta` is copied from the template at initialisation like `stage_name`; milestone and template responses (`GET/POST .../milestones`, `PATCH .../milestones/{id}`, `GET /farmers/me/crop-milestone-templates`) gain `stageNameTa` (null when none). Field names are otherwise unchanged.
10. **Audit.** Unchanged mechanism (one `crop_taxonomy.crop_master.create` / `.update` row in the same transaction); before/after now carry the named stages and `growthPatternKey`.
11. **Existing data keeps working.** Migration 0228 adds only nullable columns with no default and no backfill: existing crops (BR-257 legacy stages), universal templates, farmers' milestones and the demo seed are unchanged.
12. **Not in scope.** Farmer screens showing Tamil stage names. The Tamil names of the patterns and their stages are NULL pending a native speaker's review (not invented).

**Failure mode if unenforced.** The admin cannot describe a potato, a coriander or a tea bush with the seven fruiting stages, so farmers track stages that do not exist; a rename silently rewrites the history farmers have already worked through; two stages that differ only in punctuation collide on one template row; a typo in a pattern key is stored; or BR-254 depends on fixed codes and a crop with custom stages never starts or finishes.

**Test contract.** (`apps/api/src/modules/crops/crops.growth-patterns.test.ts`, `apps/api/src/modules/crops/crops.growth-patterns.db.test.ts`)
- `BR-264a` `GET /admin/crop-growth-patterns` returns the 8 patterns in order with ordered stages, matching the strict schema; Super Admin and Tohfa Admin 200, Farmer and Customer 403 (and the other admin roles 403 at `requirePermission`), no token 401; an inactive pattern is not listed; two queries. (both files)
- `BR-264b` Stage-code derivation (legacy names keep legacy codes; punctuation, diacritics, the 60 cap, the Tamil hash); create with named stages round-trips names, nameTa, days and order; template rows have derived codes, sequence 1..n, cumulative offsets; 0-day dropped; `stageCode` null for custom names and the legacy code for standard names. (both files)
- `BR-264c` The legacy `{stageCode, days}` shape still writes exactly the BR-257 rows (the BR-257 tests stay green, with names added to the expected responses), and re-saving a legacy crop with the named shape built from its own response keeps the same template row ids, and its farm milestones keep `template_id`. (both files)
- `BR-264d` 422 and nothing written for duplicate names (case-insensitive), names deriving the same code, more than 20 entries, an empty or whitespace name, a name or nameTa over 80, days over 3650 / negative / fractional, mixed shapes and extra keys (create and update, schema and HTTP); a bad `growthPatternKey` format is 422. (both files)
- `BR-264e` A farmer crop planted from a custom template gets milestones with the custom names, nameTa, order and target dates; with first and last stages that are NOT legacy codes, completing the first moves `PLANNED -> GROWING`, completing the last `GROWING -> HARVESTED`, a middle one nothing, and the undo rules hold. (db)
- `BR-264f` Migration 0228 adds only nullable, default-less columns; the universal templates are exactly 0036's with `stage_name_ta` NULL; its Up section has no UPDATE / DELETE and inserts only into the two new tables. (db; plus a before/after demo-seed snapshot comparison recorded with the change)
- `BR-264g` `growthPatternKey` is stored and returned (create, update, list); unknown or inactive is 422 naming `body.growthPatternKey` with nothing written (create and update, no audit row); `null` clears; absent leaves; the farmer crop list does not carry it. (both files)
- `BR-264h` The audit row, in the same transaction, carries the named stages and `growthPatternKey` (create; update before/after and changed fields); a failure after the template write leaves no crop, template change or audit row. (both files)
- `BR-264i` Reordering a template keeps its rows and leaves existing `farm_crop_milestones` identical; renaming a stage leaves the farmer's milestone unchanged except `template_id` cleared (and the trigger-stamped `updated_at`). (db)

### BR-265 — A crop type declares its sellable grades as real produce grades (storage only)

| | |
|---|---|
| **Source** | Owner request 2026-12-09 (the crop form's grade picker must store real grades, not free text: `crop_master.grade_system` is free text, empty on every crop, while every other grade in the system is the `produce_grade` enum). Extends BR-150 / BR-257 (crop taxonomy) |
| **Status** | DERIVED |
| **Layer** | Server-side: `apps/api/src/modules/crops/` (`crops.schema.ts` `supportedGrades` / `normaliseSupportedGrades`, `cropsRepo`, `cropTaxonomyAdminService`, `cropsService.listCropMaster`), `db/migrations/0229_crop_supported_grades.sql`. Permission `admin.crop_taxonomy.manage` (unchanged; no new code in `docs/rbac.json`). Audit rows as BR-150 / BR-257 |
| **Scope** | Track 1 |

**Rule.**
1. **Storage.** `crop_master.supported_grades produce_grade[] NOT NULL DEFAULT '{}'` holds the grades the crop type supports. Only the sellable grades `GRADE_1`, `GRADE_2`, `GRADE_3` may be declared: `REJECT` is goods receipt's rejection bucket, not a grade anyone sells. A database CHECK (`crop_master_supported_grades_sellable`) refuses `REJECT` even for a write that bypasses the API.
2. **API.** `POST /admin/crop-master` accepts optional `supportedGrades` (absent = `[]`); `PATCH /admin/crop-master/{id}` accepts `supportedGrades`, which REPLACES the whole set (`[]` clears it, absent leaves it, `null` is refused). Values are accepted in any order with repeats; they are stored and returned de-duplicated in the canonical order `GRADE_1, GRADE_2, GRADE_3`. `REJECT`, an unknown value (`GRADE_A`, `A`, lower case, free text) or a non-array is 422 `VALIDATION_FAILED` keyed under `body.supportedGrades`, and nothing is written. Every `CropMaster` response (admin `GET/POST/PATCH /admin/crop-master`, farmer `GET /farmers/me/crop-master`) carries `supportedGrades` (`[]` when none), read canonically whatever order was stored.
3. **Backward compatibility.** `crop_master.grade_system` and the `gradeSystem` field stay (accepted, stored, returned) and are marked DEPRECATED in `docs/openapi.yaml`. Migration 0229 backfills `supported_grades` from `grade_system` where the text mentions G1 / G2 / G3 (also `Grade 1`, `GRADE_2`; a standalone 1-3, so `G12` is not G1), e.g. `Grade (G1), Grade (G2)` -> `{GRADE_1, GRADE_2}`; every other row keeps `{}`.
4. **Audit.** Unchanged mechanism (one `crop_taxonomy.crop_master.create` / `.update` row in the same transaction); before/after carry `supportedGrades`, and a changed set is in `changed_fields`.
5. **Not enforced anywhere yet (deliberate).** Nothing checks listings, pricing, retail prices or goods receipts against a crop's `supportedGrades`; whether and where to enforce it is an owner decision still to be made, so enforcement is a deliberate follow-up, not an omission.

**Failure mode if unenforced.** The grades a crop supports stay free text that no query can use, typed differently by every admin; a crop declares `REJECT` as something it sells; the same grade is stored twice or in a random order and every screen shows it differently; or an old client that still sends `gradeSystem` breaks.

**Test contract.** (`apps/api/src/modules/crops/crops.supported-grades.test.ts`, `apps/api/src/modules/crops/crops.supported-grades.db.test.ts`)
- `BR-265` rejects `REJECT` as a supported grade (create and update, 422 on `supportedGrades`); rejects non-enum values, a non-array and `null`; de-duplicates into canonical order; the field is optional on both bodies; the response schemas require it and allow only sellable grades. (unit)
- `BR-265` create stores and returns the canonical set (absent = `[]`); PATCH replaces / leaves / clears; a record without the field reads as `[]` on the admin and farmer lists; `gradeSystem` is still accepted and returned beside it; the audit row carries it (create after; update before/after and changed fields). (both files)
- `BR-265` migration 0229 adds `supported_grades` as `produce_grade[]` NOT NULL DEFAULT `'{}'` and keeps `grade_system`; the CHECK refuses `REJECT` (23514); the backfill statement maps G1/G2/G3 mentions and leaves other text (and NULL) `[]`, and the Up section writes no other table; a value stored out of order reads back canonically; over HTTP `REJECT` is 422 on create and update with nothing written, and the admin list items carry `supportedGrades`. (db)

### BR-266 — The admin crop form's botanical name, family, classification and variety options come from the server

| | |
|---|---|
| **Source** | Owner request 2026-12-09 (the Add Crop form hard-coded four options each for scientific name, family, classification and variety; the lists must come from the server and grow with what admins add). Extends BR-257 (botanical / growing fields) |
| **Status** | DERIVED |
| **Layer** | Server-side: `apps/api/src/modules/crops/` (`cropsRepo.listCropAttributeOptionRows`, `mergeCropAttributeOptions` / `cropTaxonomyAdminService.listAttributeOptions`, `crops.admin.routes.ts` `GET /admin/crop-attribute-options`), `db/migrations/0230_crop_attribute_options.sql`. Permission `admin.crop_taxonomy.manage` (the one `GET /admin/crop-master` uses; no new code in `docs/rbac.json`) |
| **Scope** | Track 1 |

**Rule.**
1. **Reference data.** `crop_attribute_options (kind, value, created_at)`, `kind` one of `BOTANICAL_NAME`, `FAMILY`, `CLASSIFICATION`, `VARIETY`; `value` trimmed, non-empty, at most 160 characters; unique per kind ignoring case (`UNIQUE (kind, lower(value))`). Migration 0230 seeds a starter list (at least 12 plain, factual values per kind: the reference crops' botanical names plus common ones, plant families, simple crop classes, common cultivar / type names), idempotently.
2. **Endpoint.** `GET /admin/crop-attribute-options` returns `{ botanicalNames, families, classifications, varieties }` (strict; each a string array). Each list is the seeded values of that kind UNION the non-blank values already saved on NON-DELETED crops (`crop_master.botanical_name`, `family`, `classification`, `variety`; inactive crops count), trimmed; values equal ignoring case appear once, with the seeded casing if there is one, otherwise the casing first seen (oldest crop first); sorted ignoring case. Read in one query. Read-only; no audit row.
3. **Adding a value.** A value typed with "+ Add" in the form is saved on the crop row itself (the existing `POST` / `PATCH /admin/crop-master` fields), so it appears in the list for everyone automatically. There is no write endpoint for the reference table.
4. **Authorization.** Super Admin and Tohfa Admin (holders of `admin.crop_taxonomy.manage`) 200; every other role 403 at `requirePermission`; no token 401.

**Failure mode if unenforced.** Every admin sees only the four options built into the app, so the same family is typed five different ways; a value one admin adds is invisible to the next; or the list leaks values of deleted crops.

**Test contract.** (`apps/api/src/modules/crops/crops.attribute-options.test.ts`, `apps/api/src/modules/crops/crops.attribute-options.db.test.ts`)
- `BR-266` each kind fills its own list, sorted ignoring case, in one repo read; a value equal ignoring case appears once with the seed casing even when a crop row comes first; a crop-only value keeps the casing first seen; the same text under two kinds is listed under both; values are trimmed and blanks dropped; empty input gives four empty lists; the response schema is strict. (unit)
- `BR-266` migration 0230 seeds at least 12 trimmed values per kind, unique ignoring case, including the reference crops' botanical names; the table refuses a case-insensitive duplicate (23505), an unknown kind and a blank or untrimmed value (23514); values on non-deleted crops are merged in (seed casing wins), deleted crops are ignored, lists are sorted; `GET /v1/admin/crop-attribute-options` is 200 with the strict shape for Super / Tohfa Admin, 403 for Farmer, Customer, Main and Sub warehouse admins, 401 without a token. (db)

*(BR-265 and BR-266 reserved for crop growth pattern / taxonomy follow-up in base workspace.)*

---

### BR-267 — A diary entry's activity details follow its sub-activity's field definition

| | |
|---|---|
| **Source** | Owner design & decisions 2026-12-09 (Farmer diary New Entry Step 3 rich per-activity details; T1-T4, T8-T9, D1-D4, D6, D8-D9). Extends BR-42 (`BR-42c` top-level `minutes` stays unchanged per D1) and BR-237 (admin on-behalf uses the same validation functions). |
| **Status** | DERIVED |
| **Layer** | Shared contract `packages/shared-types/src/diaryActivityFields.ts`; API `apps/api/src/modules/farm-diary/farm-diary.service.ts` (`createEntryForFarmer`, `updateEntryForFarmer`); Mobile `apps/mobile/src/roles/farmer/screens/farm/diary/ActivityFieldsForm.tsx` & `activityFieldsLogic.ts`. |
| **Scope** | Track 2 |

**Rule.**
1. **Single shared field table (T1, D6).** `DIARY_ACTIVITY_FIELDS` in `packages/shared-types/src/diaryActivityFields.ts` defines per-sub-activity detail fields keyed by real `diary_sub_activities.key` rows (34 mapped seeded keys plus 2 D6 keys `land_prep.base_manure_application` and `livestock.produce_collection_milk_eggs`). Sub-activities without a definition (the 9 uncovered seeded keys and any later admin-added keys) fall back to Time Spent only and accept only `activityFields: {}` (T8).
2. **Canonical payload & Time Spent (T2, T3, D1, D8).** Choice/segmented fields store UPPER_SNAKE option codes (`water_mgmt.irrigation` keeps `irrigationMethod` with `DRIP` | `SPRINKLER` | `FLOOD`); steppers/numbers store JSON numbers; text stores trimmed strings; quantities store `{ value, unit }` with UPPER_SNAKE unit codes (`KG`, `BAGS`, `L`, `ML`, `UNITS`). Empty optional fields are omitted. `minutes` is always top-level per BR-42c / D1 and MUST NOT appear inside `activityFields`. For sowing keys (`sowing_planting.seed_sowing`, `sowing_planting.transplanting`) under `hideSowingMethodChoice: true` (D8), the app auto-populates `method` (`DIRECT_SOWING` / `TRANSPLANTING`) and hides the choice row.
3. **Shape check on create and edit (D3, D9).** Under `enforceRequiredOnServer: false` (D3), the server checks shape, field names, types, allowed option/unit codes, and numeric/text limits (`qty` value > 0, <= 1,000,000, <= 3 decimals; `labourCount` & `bedCount` integer `0..999`; other integer counts `0..1,000,000`; `germinationPercent` integer `0..100`; text trimmed length `1..120`), while accepting `{}` for every sub-activity; requiredness is enforced in the farmer mobile form before submit. On `PATCH`, shape re-checking runs against the effective sub-activity and effective `activityFields` whenever `activityFields` or `subActivityKey` is present; edits touching neither (e.g. `notes` only) leave legacy rows untouched. Admin on-behalf creates/edits share `createEntryForFarmer` / `updateEntryForFarmer` and receive the identical shape check.

**Failure mode if unenforced.** Unknown keys, wrong value casing (`'Drip'` vs `'DRIP'`), out-of-range numbers or malformed quantity objects corrupt downstream reporting and crop traceability, while mismatched `subActivityKey` edits leave orphaned fields from a different activity. **HTTP error (T4):** 422 `VALIDATION_FAILED` with `errors["body.activityFields.<fieldKey>"]` and nothing written (no entry, workers or photo).

**Test contract.** (`apps/api/src/modules/farm-diary/farm-diary.activity-fields.test.ts`, `farm-diary.test.ts`, `farm-diary.activity-fields.db.test.ts`, `apps/api/src/seed/demo/demoSeed.db.test.ts`, `apps/mobile/src/roles/farmer/tests/diary_entry_rich_details.test.tsx`, `diary_activity_fields_logic.test.ts`)
- `BR-267a` Every key in `DIARY_ACTIVITY_FIELDS` is a seeded `diary_sub_activities` key or one of the 2 D6 keys; all 34 mapped keys are present and all 9 uncovered keys use the T8 fallback.
- `BR-267b` The table matches the owner design field-for-field in order, type, option codes, units, required flags and stepper defaults; `diaryActivityFieldsFor` applies D1 and D8.
- `BR-267c` Pure checker rejects unknown keys, wrong types, disallowed options/units, invalid qty/integers/percent/text lengths, `minutes` inside `activityFields`, any key on fallback activities, accepts `{}`, and checks required keys when `enforceRequiredOnServer` is enabled.
- `BR-267d` Unit create accepts valid details (irrigation, harvesting, pest scouting) and rejects invalid details with 422 naming `body.activityFields.<key>` before any write.
- `BR-267e` Unit edit rejects mismatched `subActivityKey` changes (422), accepts updated matching details (200), and permits notes-only edits on legacy free-form entries.
- `BR-267f` PostgreSQL HTTP tests verify farmer create/edit and admin on-behalf create (`422` invalid, `201` `{}`).
- `BR-267g` Demo seed Stage A runs green after migrating `'Drip'` / `'Sprinkler'` to `'DRIP'` / `'SPRINKLER'` (T9).

---

### BR-268 — A diary entry's date is not in the future and may carry a time of day

| | |
|---|---|
| **Source** | Owner design & decision D5, 2026-12-09 (Farmer diary New Entry Step 1 Date & Time). |
| **Status** | DERIVED |
| **Layer** | Migration `db/migrations/0231_diary_entry_activity_time.sql`; API `apps/api/src/modules/farm-diary/` (`farm-diary.schema.ts`, `farm-diary.repo.ts`, `farm-diary.service.ts` `DIARY_SERVER_DESIGN_DEFAULTS.allowFutureActivityDate`); Mobile Step 1 & Step 3. |
| **Scope** | Track 2 |

**Rule.**
1. **No future activity date (D5).** Under `allowFutureActivityDate: false`, create and update reject any `activityOn` strictly after today in `Asia/Kolkata` with 422 `VALIDATION_FAILED` naming `body.activityOn` and writing nothing. Today and past dates remain valid (`BR-43c` unchanged on edit).
2. **Optional wall-clock `activityTime` (D5).** Migration 0231 adds nullable `diary_entries.activity_time time` with no default and no backfill. Create accepts optional `activityTime` in 24-hour `HH:MM` format; update accepts `HH:MM` or `null` to clear; read/summary responses return `activityTime` (`'HH:MM'` or `null`). Mobile Step 1 captures initial wall-clock `HH:MM` when opened (non-editable in this pass per D5) and passes it through Step 3.

**Failure mode if unenforced.** Farmers could backdate entries into the future or store malformed time strings, while backfilling a default column value would fabricate timestamps on historical rows.

**Test contract.** (`farm-diary.test.ts`, `farm-diary.activity-fields.db.test.ts`, `apps/mobile/src/roles/farmer/tests/diary_entry_rich_details.test.tsx`)
- `BR-268a` Future `activityOn` (IST) -> 422 naming `body.activityOn` with nothing written; today and past dates -> 201/200 (unit & db).
- `BR-268b` Valid `HH:MM` `activityTime` stores and round-trips (`'09:15'`), omitted returns `null`, invalid formats (`'25:00'`, `'9:5'`) return 422, `null` update clears it (unit & db).
- `BR-268c` Migration 0231 Up section adds only a nullable `time` column with no `DEFAULT`, `NOT NULL`, `UPDATE` or `DELETE`; pre-existing rows read `activityTime: null`.

### BR-269 — A learning article carries one optional cover photo and up to six more, uploaded by an admin, served as signed URLs

| | |
|---|---|
| **Source** | Owner request 2026-12-09 (learning articles must be able to carry photos: one cover plus up to 6 more, at most 7 in all, JPG/PNG/WebP). Extends BR-59 (learning hub), BR-59t (review workflow) and BR-16 (EXIF stripping); reuses BR-263's attach checks and signer |
| **Status** | DERIVED |
| **Layer** | Server-side: `apps/api/src/modules/uploads/uploads.schema.ts` (upload purpose `ARTICLE_IMAGE`, `IMAGE_ONLY_PURPOSES`, `PURPOSE_SIGN_PERMISSION`), `apps/api/src/modules/crops/cropImage.ts` (`resolveImageUpload`, shared with BR-263), `apps/api/src/modules/learning-hub/` (`learning-hub.schema.ts`, `LearningHubService` article methods, `learningHubRepo.replaceArticleImages` + the `images` column of every article read), `db/migrations/0232_learning_article_images.sql`. Permissions: `upload.signed_url.create` (route) plus `learning.admin.manage` (unchanged codes; no new code in `docs/rbac.json`) |
| **Scope** | Track 1 |

**Rule.**
1. **Storage.** `learning_article_images (id, article_id → learning_articles ON DELETE CASCADE, upload_id → uploads, sort_order, is_cover, created_at)`. The cover is stored at `sort_order` 0 with `is_cover = true`; the extras at 1..n in the order sent (also when there is no cover). At most one cover per article (partial unique index), one row per position and per upload. Only the upload is referenced; its storage key is read through it and never stored or returned.
2. **Upload.** Photos are uploaded with `POST /uploads/sign` purpose `ARTICLE_IMAGE` (key prefix `article_image/`), then a PUT of the bytes. `ARTICLE_IMAGE` accepts only `image/jpeg`, `image/png`, `image/webp` (else 422 `VALIDATION_FAILED` naming `body.contentType`) and the common size cap (`UPLOAD_MAX_BYTES`). Signing it additionally needs `learning.admin.manage` (else 403 `FORBIDDEN`). It is never recorded as a public upload.
3. **Attach.** `POST /admin/learning/articles` and `PATCH /admin/learning/articles/{id}` accept optional `coverImageUploadId` (uuid or `null`) and `imageUploadIds` (array of uuid, ordered). PATCH: an absent field leaves that part unchanged; `coverImageUploadId: null` removes the cover; `imageUploadIds` replaces the whole extra set (`[]` clears it). The RESULTING set must have at most 6 extras, no extra twice, and the cover not also an extra. An upload that is not already one of this article's photos must pass BR-263's checks for purpose `ARTICLE_IMAGE`: the caller's own upload, signed for `ARTICLE_IMAGE`, an image type, bytes present in storage that sniff as JPEG/PNG/WebP; EXIF/XMP/IPTC still present is stripped and written back (BR-16). A photo already on the article is kept without re-checking its uploader, so a second admin can keep or reorder a colleague's photos; once removed, re-attaching it is a new attach. Any refusal is 422 `VALIDATION_FAILED` with `errors["body.coverImageUploadId"]` or `errors["body.imageUploadIds"]` (malformed bodies, more than 6 or a repeated id are refused by request validation, also 422 `VALIDATION_FAILED`), and NOTHING is written (no article, no change, no audit row).
4. **Audit.** The article write, its photo rows and its one `audit_log` row (`learning.article.create` / `.update` / `.delete`, and the review actions) are one transaction. Before/after carry `coverImageUploadId` and `imageUploadIds` (upload ids), never a signed URL or storage key; a change is in `changed_fields`.
5. **Serving.** Every article response, admin (`GET/POST/PATCH /admin/learning/articles`, `GET /admin/learning-hub`, review actions) and farmer (`GET /farmers/me/learning/articles` list and `/{id}` detail), carries `coverImageUrl: string | null` and `images: [{ id, url, sortOrder }]` (the extras only, in order; `id` is the upload id, `sortOrder` 0-based among the extras). URLs are 15-minute signed read URLs from the same helper as BR-263. The list carries the photos too; they are read in the same query as the page (no per-article read).
6. **Visibility.** Photos are read through the article row, so they are exactly as visible as the article: farmer reads stay published-only, and an unpublished article's photos are unreachable by a farmer (404 / absent). Review state does not hide them (BR-59t: rejecting does not unpublish).
7. **Delete / replace.** Deleting an article cascades its photo rows. Replaced, cleared or cascaded photos leave their upload rows and files in place for the upload cleanup (an orphan sweep is a later job, not implemented).
8. **Not in scope.** Videos, trainings and groups; the mobile screens (another team).

**Failure mode if unenforced.** A farmer or customer uploads a picture into an article; an admin attaches someone else's or a half-uploaded file; a photo carrying a farm's GPS reaches farmers (BR-16); a storage key or permanent URL leaks; a draft article's photos leak through the farmer list; or a failed save leaves an audit trail claiming a change.

**Test contract.** (`apps/api/src/modules/learning-hub/learning-hub.article-images.test.ts`, `apps/api/src/modules/learning-hub/learning-hub.article-images.db.test.ts`)
- `BR-269a` Create with an own cover and extras returns a signed `coverImageUrl` and ordered `images` (ids = upload ids, `sortOrder` 0..n), stores cover at 0 and extras after it, never a key; the audit row carries the upload ids, not URLs; without photos `coverImageUrl` is null and `images` `[]`. (unit)
- `BR-269b` PATCH: omitted leaves the photos; `imageUploadIds` replaces / reorders; `coverImageUploadId: null` clears only the cover; `[]` clears the extras; before/after/changed fields audited; no file deleted. (unit)
- `BR-269c` More than 6 extras, a repeated extra, a non-uuid or `imageUploadIds: null` is refused by the body schema; a cover that is also an extra is 422 (create on `body.imageUploadIds`, a cover-only PATCH on `body.coverImageUploadId`), nothing written; moving an extra to the cover in one request is allowed. (unit)
- `BR-269d` Another user's upload, an unknown id, a `CROP_IMAGE` upload, a never-PUT upload, a PDF and non-image bytes are 422 on the right field, nothing written or audited (create and update). (unit)
- `BR-269e` A photo still carrying EXIF is stripped when attached. (unit)
- `BR-269f` A second admin can keep and reorder photos already on the article; a new photo must be their own. (unit)
- `BR-269g` Farmer list and detail carry the photos of published articles, the list in one repo read; an unpublished article (also after unpublishing) and its photos are unreachable by a farmer; admin reads still carry them. (unit)
- `BR-269h` Super / Tohfa Admin sign `ARTICLE_IMAGE` (jpeg/png/webp) under `article_image/`; Farmer, Customer, Sub / Main warehouse admin and Farmer Admin are 403; a PDF is 422 on `body.contentType`. (unit)
- `BR-269i` Migration 0232: columns NOT NULL; a second cover, a repeated position, a repeated upload (23505), a negative position (23514) and an unknown upload (23503) are refused; deleting the article cascades its photo rows and leaves the uploads. (db)
- `BR-269j` Over HTTP: sign -> PUT -> create -> reorder by another admin -> title-only PATCH -> clear cover -> clear extras -> re-attach (own only) -> delete; signed URL serves EXIF-free bytes with `private, no-store`, bare key 404; audit rows carry upload ids. (db)
- `BR-269k` Over HTTP the refusals of BR-269c/d are 422 `VALIDATION_FAILED` with nothing written or audited; a refused create leaves no article. (db)
- `BR-269l` Over HTTP farmers get signed photos on published articles (list + detail, strict schemas); a draft's (and an unpublished article's) photos never appear; admins still see them. (db)
- `BR-269m` Over HTTP non-admins are 403 for signing `ARTICLE_IMAGE` and for creating an article with photos; a PDF `ARTICLE_IMAGE` is 422. (db)

### BR-270 — A farmer sees, read-only, the active communities their learning groups belong to, with aggregate counts only

| | |
|---|---|
| **Source** | Owner request 2026-12-09 (the farmer app shows only groups, so a farmer never sees which community a group belongs to). Extends BR-59s (communities as group containers), BR-59 (learning hub) and BR-16 (farm anonymity) |
| **Status** | DERIVED |
| **Layer** | Server-side: `apps/api/src/modules/communities/` (`farmerCommunitiesRouter`, `FarmerCommunitiesService`, `farmerCommunitiesRepo`, `listFarmerCommunitiesQuery` / `farmerCommunityResponse` / `farmerCommunityDetailResponse`), `apps/api/src/modules/learning-hub/` (`mapFarmerGroup`, `ACTIVE_COMMUNITY_SQL`, `PUBLISHED_GROUP_SQL`, `community_name` on the group reads). Permission `farmer.learning.view` (the one the farmer group list uses; no new code in `docs/rbac.json`). Dev demo data: `apps/api/src/seed/demo-communities/` (`pnpm --filter @tohfa/api seed:demo-communities`, opt-in `SEED_DEMO_COMMUNITIES=true`). No migration |
| **Scope** | Track 1 |

**Rule.**
1. **Definitions.** An *active* community is not archived (`is_archived = false`, `archived_at IS NULL`) and not deleted (`deleted_at IS NULL`). Learning groups have no `is_published` column: a *published* group is one that is not archived (`archived_at IS NULL`, BR-59q). Review state does not hide a group (BR-59t: review and publication are independent).
2. **List.** `GET /farmers/me/learning/communities?page&limit` (paging as `GET /farmers/me/learning/groups`: page 1..10000 default 1, limit 1..100 default 20, unknown query keys 422) returns `{ items, total, page, limit }` of the active communities that hold at least one published group, newest first (`created_at DESC, id`). Each item is exactly `{ id, name, description (nullable), groupCount, memberCount, isMember }`: `groupCount` = published groups in it; `memberCount` = distinct farmers who are members of at least one of its published groups; `isMember` = the caller is a member of at least one of its published groups. A farmer whose only membership is in an archived group is neither counted nor a member.
3. **Detail.** `GET /farmers/me/learning/communities/{id}` returns the same fields plus `groups`: its published groups, newest first, each in exactly the farmer group list item shape (`mapFarmerGroup`), with the caller's `isJoined`. An unknown, archived, deleted or group-less (no published group) community is 404 `NOT_FOUND`, never 403 (CLAUDE.md §2.1). A non-uuid id is 422.
4. **Group DTO.** Every farmer group read (`GET /farmers/me/learning/groups`, `/groups/{id}`, and the community detail's `groups`) carries `communityId` (null for a standalone group) and `communityName` (the community's name while it is active; null for a standalone group and for an archived or deleted community). Admin group reads are unchanged.
5. **Privacy (BR-16).** The community item is an allow-list serializer: no member identity (farmer id, name, phone, village), no moderation `rules`, `category` or creator, and no farm, plot or zone data ever reaches a farmer through these endpoints; the only numbers are the two aggregate counts.
6. **Authorization.** Both endpoints are `requireAuth → requirePermission('farmer.learning.view') → validate`. The read is not farm-scoped (the grant is `all`); the caller's farmer id only sets `isMember` / `isJoined`. A holder with no farmer profile (an admin role that also holds `farmer.learning.view`) reads the same lists with every flag false, as on the group list. Customer and warehouse admins are 403; no token is 401. The admin community endpoints (`community.group.moderate`) are unchanged.
7. **Read-only.** No write, no audit row. Joining stays per group (BR-59c).

**Open owner items.** `communityId` is kept on a group whose community is archived (only `communityName` is null), so the app should link to the community only when `communityName` is non-null. The existing farmer group list still lists archived groups and still carries the review metadata (`reviewStatus`, `reviewedBy`, `reviewNote` …) of BR-59t; both pre-date this rule and are unchanged by it.

**Failure mode if unenforced.** A farmer sees an archived or empty community, or a withdrawn group inside one; counts include members of withdrawn groups; or a farmer learns who else is in a community (BR-16).

**Test contract.** (`apps/api/src/modules/communities/communities.farmer.test.ts` unit, `apps/api/src/modules/communities/communities.farmer.db.test.ts` db)
- `BR-270` The list passes page/limit/farmer to the repo and returns the `{ items, total, page, limit }` envelope (strict schema); paging mirrors the group list; with no farmer profile `isMember` is false; the item is an allow-list (extra row columns such as rules, creator or member identities never appear); an unknown/hidden community is 404 `NOT_FOUND` and its groups are not read; the detail's groups are exactly `mapFarmerGroup` items with `isJoined`; an archived group is never listed even if the repo returns one; the farmer group list and detail always carry `communityId` and `communityName`; the admin group list has no `communityName`. (unit)
- `BR-270` Against PostgreSQL: the list shows an active community with published groups and never an archived, deleted, empty or only-archived-groups community; `groupCount` / `memberCount` / `isMember` count published groups only (a farmer only in an archived group is neither); the detail lists only published groups with `isJoined`, equal to the farmer group list item; every hidden community and an unknown id are 404; group reads carry the active community's name and null for an archived/deleted community or a standalone group; no response contains a farmer, user, farm or plot id, a farmer or farm name, or the community rules. (db)
- `BR-270` Over HTTP: a farmer lists the active community and not the archived one, the archived one's detail is 404 (not 403), unknown 404, non-uuid 422; the farmer group list carries `communityName` (null for the archived community); the admin listing still returns the archived community in the admin shape and is 403 for a farmer; the farmer endpoints are 401 without a token and 403 for customer, main and sub warehouse admins. (db)

### BR-271 — A diary entry is either a CROP entry (plot and growing crop) or a FARM entry (no crop); the category decides

| | |
|---|---|
| **Source** | Owner decision 2026-12-09: Livestock and Farm Maintenance work (fencing, repairs, feeding, milking) is not about any crop, and a farmer with no crop planted could log nothing, because every entry needed a plot and a GROWING crop (BR-42b). Two kinds of entry: CROP (exactly as before) and FARM (no crop). Extends BR-42, BR-43, BR-45, BR-228, BR-237, BR-255, BR-258 |
| **Status** | DERIVED |
| **Layer** | Migration `db/migrations/0234_diary_farm_scope.sql`; seed `db/seed/001_reference.sql`; API `apps/api/src/modules/farm-diary/` (`farm-diary.schema.ts`, `farm-diary.repo.ts` `findActiveSubActivityScope` / `ENTRY_SELECT` / `listEntries`, `farm-diary.service.ts` `createEntryForFarmer` / `updateEntryForFarmer` / taxonomy admin service). Permissions unchanged (`farmer.diary.*`, `farmer.farm_records.manage`, `farmer.profile.view_all`, `admin.diary_taxonomy.manage`; no change to `docs/rbac.json`). Audit rows as BR-45 / BR-237 |
| **Scope** | Track 1 |

**Rule.**
1. **The category decides the kind.** `diary_activity_categories.applies_to` is `CROP` or `FARM` (NOT NULL, default `CROP`). Migration 0234 sets `farm_maintenance` and `livestock` to `FARM` (by key, only where still the default); every other category stays `CROP`. A sub-activity belongs to its category's kind.
2. **Entry kind.** `diary_entries.plot_id` and `farm_crop_id` are nullable. An entry is a FARM entry iff `farm_crop_id IS NULL`. A database CHECK (`diary_entries_crop_entry_has_plot`: `farm_crop_id IS NULL OR plot_id IS NOT NULL`) keeps every crop entry on a plot. Existing rows are all CROP entries and are not changed. An entry's kind is read from the entry itself, never from its category's current `applies_to` (an older entry filed under `farm_maintenance` with a crop stays a CROP entry).
3. **Create (farmer `POST /farmers/me/diary/entries` and admin on-behalf `POST /admin/farmers/{farmerId}/diary/entries`).** After the BR-42a pair check (which now also yields the category's kind):
   - **CROP category:** unchanged. `plotId` is required (absent is 422 `VALIDATION_FAILED` naming `body.plotId`; it is optional only at the schema level, because zod cannot see the category's kind), must be the farmer's own plot (404 `NOT_FOUND` otherwise, BR-40a), `farmCropId` optional (the plot's most recent GROWING crop), BR-42b `DIARY_NO_ACTIVE_CROP`, BR-258 crop filter.
   - **FARM category:** `farmCropId` must be absent (422 `VALIDATION_FAILED` naming `body.farmCropId`). `plotId` is optional; when sent it must be the farmer's own plot (404 `NOT_FOUND` for another farmer's or an unknown plot, never 403) and the plot's crop is NOT attached. No crop rule and no BR-258 check.
   - Both kinds: BR-42c `minutes`, BR-44 workers, BR-267 `activityFields`, BR-268 date/time, photos and notes exactly as before. Nothing is written when any check fails.
4. **Edit.** Plot, crop and kind are not editable (BR-43). A `PATCH` whose `categoryKey` changes to a category of the other kind is 422 `VALIDATION_FAILED` naming `body.categoryKey`; the check runs only when the category changes. The BR-258 re-check on a changed `subActivityKey` runs only for an entry with a crop.
5. **Responses.** Every entry shape (list summary, detail, create/update response, admin reads) carries `plotId` (uuid or null), `plotName` (or null), `farmCropId` (uuid or null), `cropName` (`crop_master.name`, or null) and `appliesTo` (`CROP` | `FARM`). Names are read by key at request time, with no soft-delete filter (a historic entry keeps naming its plot and crop).
6. **Lists.** The farmer's main list (`GET /farmers/me/diary/entries`) and calendar include FARM entries; the `plotId` filter includes FARM entries logged on that plot. New optional list filters: `farmCropId` (one crop's entries — never a FARM entry) and `appliesTo` (`CROP` | `FARM`). The admin farm-records diary read (BR-228, `GET /admin/farmers/{farmerId}/diary[/entries[/{entryId}]]`) includes FARM entries; its scope is decided by the farmer's zone exactly as before (out of scope stays 404 for the farmer, never 403), so a FARM entry with no plot is visible exactly when its farmer is. The admin produce calendar and a crop record's diary count (BR-255) exclude FARM entries (they have no crop record).
7. **Taxonomy.** Every category in `GET /farmers/me/diary/taxonomy`, `GET /admin/diary/categories` (`categories` and `items`) and the admin category write responses carries `appliesTo`. `POST /admin/diary/categories` accepts optional `appliesTo` (default `CROP`); `PATCH /admin/diary/categories/{key}` changes it only when sent, and refuses `FARM` (422 naming `body.appliesTo`) while any activity of the category has crop links. `POST /admin/diary/activities` accepts optional `category.appliesTo`: the kind of a NEW category (default `CROP`); for an existing category it must equal that category's kind (422 naming `body.category.appliesTo`). BR-258 `cropIds` on an activity of a FARM category: see BR-258 item 8 (422 naming `body.cropIds`).
8. **Down.** The 0234 Down raises (deletes nothing) while any FARM entry exists.

**Failure mode if unenforced.** Farm-level work (fencing, repairs, livestock) cannot be logged, or is logged against an unrelated crop and pollutes that crop's history and the produce calendar; a farmer with no crop planted can log nothing; a FARM entry quietly picks up a crop, or a crop entry loses its plot; an entry changes kind on edit and silently leaves or joins a crop's history; a farmer files a FARM entry on another farmer's plot.

**Test contract.** (`apps/api/src/modules/farm-diary/farm-diary.test.ts` unit, `apps/api/src/modules/farm-diary/farm-diary.farm-scope.db.test.ts` db)
- `BR-271a` A FARM activity with no plot and no crop is created (also for a farmer with no plot or crop at all) and reads back with `appliesTo: FARM` and null `plotId`, `plotName`, `farmCropId`, `cropName`; the row stores NULLs.
- `BR-271b` A FARM activity on the farmer's own plot stores the plot (and its name) but no crop, even when the plot grows one; another farmer's plot is 404 `NOT_FOUND` and writes nothing.
- `BR-271c` `farmCropId` on a FARM activity is 422 naming `body.farmCropId` and writes nothing.
- `BR-271d` A CROP activity without `plotId` is 422 naming `body.plotId`; on a plot with no GROWING crop it is still `DIARY_NO_ACTIVE_CROP`; a valid one reads back `appliesTo: CROP` with `cropName`.
- `BR-271e` The main list, the plot filter and the calendar include FARM entries; keyset paging returns every entry once; `farmCropId` returns only that crop's entries; `appliesTo` filters by kind; the admin produce calendar, its month `activity` count and a crop record's `diaryEntryCount` exclude FARM entries.
- `BR-271f` An edit moving a FARM entry to a CROP category, or a CROP entry to a FARM category, is 422 naming `body.categoryKey` and changes nothing; a FARM entry edits within its kind.
- `BR-271g` An admin on-behalf FARM create works under the same rules and writes its audit row; the BR-228 admin read lists FARM entries for an in-zone Farmer Admin and stays 404 out of zone.
- `BR-271h` Every category in the farmer and admin taxonomies carries `appliesTo` (Maintenance and Livestock `FARM`); admin create defaults to `CROP`; `PATCH` changes it only when sent.
- `BR-271i` `cropIds` on an activity of a FARM category is 422 naming `body.cropIds` on create, `PATCH` and the bulk create (nothing saved), `[]` is accepted; a CROP category with crop-linked activities cannot become FARM.
- `BR-271j` The request schemas accept a create body without `plotId`, `appliesTo` on the category bodies and `farmCropId` / `appliesTo` on the list query; the entry response schema accepts the nulls.
- `BR-271k` Migration 0234 Up makes both columns nullable, adds the CHECK (a crop entry without a plot is refused by the database), marks exactly Maintenance and Livestock FARM and leaves every existing entry row identical; Down restores the old schema when there is no FARM entry and refuses while one exists.

**Open items (not decided by this rule).** (i) The demo seed records diary entries only as crop history, so it gained no FARM entries; its one Maintenance entry on a crop (plum orchard) now uses the CROP activity `water_mgmt.irrigation`. (ii) A database that already ran the earlier demo seed keeps that Maintenance entry as a CROP entry (item 2), and a re-run of the seed adds the irrigation entry beside it.

### BR-272 — A diary entry may carry one private voice note, recorded by its farmer, AAC/MP4 audio up to `diary.voice_note_max_seconds`, served only as a short-lived signed URL

| | |
|---|---|
| **Source** | Owner decisions 2026-12-09 (V1–V12) extending BR-40, BR-41, BR-42, BR-43; implements BR-41's "voice notes" privacy clause |
| **Status** | DERIVED |
| **Layer** | Migration `db/migrations/0235_diary_voice_note.sql`; RBAC `docs/rbac.json` (`farmer.diary.voice_note.listen`); API `apps/api/src/storage/audioProbe.ts`, `storage.routes.ts`, `modules/uploads/`, `modules/farm-diary/`, `modules/system-config/`, `modules/certifications/` (`/config/farmer`); Mobile Step 3 & `FarmDiaryScreen.tsx` |
| **Scope** | Track 1 + Track 2 (Farmer app) |

**Rule.**
1. **Configurable duration cap (V1).** `system_config` key `diary.voice_note_max_seconds` defaults to `60` (seconds) and is admin-editable (`EDITABLE_BUSINESS_KEYS`, integer in `[5, 180]`). Read by `farmDiaryRepo.getVoiceNoteMaxSeconds` (fallback `60`) and exposed to the farmer app via `GET /v1/config/farmer` as `diaryVoiceNoteMaxSeconds`.
2. **One note per entry; farmer-recorded only (V2, V9).** At most one voice note per diary entry (`voice_note_upload_id`, partial unique index `idx_diary_entries_voice_note_upload_id`). Only the farmer may record/attach/replace/clear a voice note: signing `DIARY_VOICE_NOTE` requires `farmer.diary.create_own` (so CUSTOMER, FARMER_ADMIN, warehouse admins, and anonymous farmer-application uploads return `403`). Admin on-behalf `POST`/`PATCH` refuses `voiceNoteUploadId` (`422` naming `body.voiceNoteUploadId`), and admin note edits log an audit snapshot keeping `voiceNoteUploadId` and `voiceNoteDurationS` while never logging `voiceNoteUrl` or `voiceNoteKey`.
3. **Format and size bounds (V3, V5, V6).** Sign-time `contentType` accepts `audio/mp4`, `audio/x-m4a`, or `audio/aac` strictly for audio-only purposes (`DIARY_VOICE_NOTE`), while image/PDF purposes refuse audio (`422` naming `body.contentType`). Stored keys are always `diary_voice_note/<uuid>.m4a` (`is_public = false`) regardless of client `fileName`. Sign-time and attach-time byte ceiling is `maxSeconds * 32_768` bytes (`VOICE_NOTE_MAX_BYTES_PER_SECOND = 32_768`). At attach time, `probeMp4Audio` verifies an ISO-BMFF container (`ftyp` first, `moov/mvhd` v0 or v1 with duration > 0, `trak/mdia/hdlr` `soun`, no `vide` track). Durations `< 0.5 s` or `> maxSeconds + 1 s` are rejected (`422` on `body.voiceNoteUploadId`); stored `voice_note_duration_s` is `max(1, round(durationSeconds))` clamped to `maxSeconds`.
4. **Raw client key & duration removed (V7).** `voiceNoteKey` and `voiceNoteDurationS` are removed from create/update request schemas (`.strict()` rejects them with `422`) and `voiceNoteKey` is never serialized in any HTTP response. `voiceNoteUploadId` (`uuid`, nullable on `PATCH`) replaces them (`null` clears upload FK, key, and duration without deleting the storage object).
5. **Private serving & role visibility (V8, V10).** Detail/create/update responses expose `voiceNoteUrl` (15-minute signed read URL; `GET /storage/*.m4a` returns `Content-Type: audio/mp4`, `Cache-Control: private, no-store`) and `voiceNoteDurationS`. List summaries include `voiceNoteDurationS` only (never a URL). Legacy rows without `voice_note_upload_id` and soft-deleted entries never expose audio or durations. On admin diary reads (`/admin/farmers/{farmerId}/diary*`), `farmer.diary.voice_note.listen` gates audio visibility (`SUPER_ADMIN`/`TOHFA_ADMIN` `all`, `FARMER_ADMIN` `view` zone-scoped, `MAIN_WH_ADMIN`/`SUB_WH_ADMIN`/`FARMER`/`CUSTOMER` `none`); actors without that permission receive `voiceNoteUrl: null` and `voiceNoteDurationS: null` without minting a signed URL.
6. **Attach flow & list playback (V11, V12).** Mobile uploads right after recording stops, creates the entry without voice fields, then attaches via `PATCH { voiceNoteUploadId }` with partial-failure retry mirroring diary photos (no duplicate creates). `FarmDiaryScreen.tsx` plays saved notes by fetching a fresh detail signed URL and caching to app storage before playback.

**Failure mode if unenforced.** Spoofed durations or non-audio payloads reach storage; raw keys or long-lived URLs leak farm recordings to customers or unauthorized warehouse staff; duplicate create retries corrupt diary history.

**Test contract.** (`apps/api/src/modules/farm-diary/farm-diary.voice-note.test.ts` unit, `farm-diary.voice-note.db.test.ts` db)
- `BR-272a` Sign validation (`DIARY_VOICE_NOTE`, audio/non-audio MIME checks, `.m4a` extension, size cap, RBAC + applicant sibling `403`).
- `BR-272b` Pure ISO-BMFF `probeMp4Audio` (v0/v1, `moov` before/after `mdat`, hostile inputs -> `null`) and 8-step `resolveVoiceNoteUpload` refusals (`422` on `body.voiceNoteUploadId`).
- `BR-272c` Diary create/update rounding/clamping, `.strict()` rejection of legacy fields, replace/clear/keep, duplicate upload rejection.
- `BR-272d` Serving headers (`audio/mp4`, `private, no-store`), tampered signature `404`, list summary URL omission, cross-farmer/customer blocks, V10 warehouse admin null redaction, legacy row isolation, soft-delete hiding.
- `BR-272e` Admin on-behalf refusal + audit log privacy (`voiceNoteUploadId` present, never `http` or `diary_voice_note/`).
- `BR-272f` Dynamic `diary.voice_note_max_seconds` (`GET /config/farmer`, `[5, 180]` bounds, cap enforcement, `60` fallback).
- `BR-272g` Migration `0235_diary_voice_note.sql` Up/Down/Up without modifying existing rows.

### BR-273 — Labour a farmer logs in the diary for a REGISTERED daily-pay worker is part of that worker's Workforce pay, never paid twice for a day already marked present

| | |
|---|---|
| **Source** | Owner decision 2026-12-09 ("option 2": link farm-diary labour to Workforce payroll). Extends BR-41 (pay computed, never stored, one shared function) and BR-44 (diary worker rows) |
| **Status** | DERIVED |
| **Layer** | Migration `db/migrations/0236_diary_worker_link.sql` (`diary_entry_workers.worker_id`); API `modules/farm-diary/` (link validation on create/update, farmer and admin on-behalf paths), `modules/workforce/` (`computeWorkerPay`, `workforceRepo.listDiaryLabourForWorkers`, payroll summary, workforce summary, payout guard) |
| **Scope** | Track 1 + Track 2 (Farmer app) |

**Rule.**
1. **Link.** A diary worker row (`DiaryWorkerInput`) may carry `workerId`, the id of a registered worker (`workers`). It must be an active (not soft-deleted) worker on a live farm of the entry's farmer — the farmer's own for a farmer write, the target farmer's for an admin on-behalf write. Otherwise the create or update is refused with `422 VALIDATION_FAILED` and `errors["body.workers.<i>.workerId"]`; another farmer's worker, a removed worker and an id that does not exist get the same status and message (BR-36: existence is not revealed). Omitted or `null` means a typed (free-text) worker, which behaves exactly as before and never reaches payroll. `workers` on PATCH still replaces the whole set, so the link is re-sent with each row. Responses carry `workerId` (`null` for typed rows); the admin on-behalf audit images include it. Rows that existed before 0236 stay unlinked; nothing is matched by name.
2. **Amount.** A linked row is worth `round(hoursWorked × wageRatePaise)` paise, rounded half up to a whole paisa, computed in exact numeric arithmetic (Postgres `ROUND(numeric)`), never a JS float.
3. **Pay.** In `computeWorkerPay` (the one BR-41c function), a linked row adds its amount to the worker's gross for the entry's `activityOn` date, only when ALL of these hold: (a) the worker's `payType` is `daily` — a monthly (salaried) worker's pay stays the monthly amount and their diary labour adds 0; (b) the worker is NOT marked present in `worker_attendance` on that date — a present day is already paid at `payRatePaise`, so the diary amount for that date is not added (an attendance row with `present = false`, or no row, does not block it); (c) the entry is not soft-deleted; (d) the date is inside the pay period, both ends inclusive. Several linked rows of the same worker on the same date (several entries that day) all count, still only when the worker is not present that day.
4. **One figure everywhere.** `grossPaise` = attendance/monthly gross + `diaryLabourPaise`; `netPayablePaise = grossPaise − advancesPaise`; `paidStatus` is unchanged (exact-period payout). The payroll summary returns `diaryLabourPaise` per worker (already inside `grossPaise`, for transparency); the workforce summary's `payrollDueThisMonthPaise` (still pending workers only, each floored at 0) and the payout guard (`amountPaise ≤ netPayablePaise`) use the same figure. The crop-hours summary stays attendance-only (diary rows are not attributed to a planting's attendance cost).
5. The diary row's own `paymentStatus` (`PENDING`/`PAID`) is not read by payroll.

**Failure mode if unenforced.** Labour the farmer recorded for a registered worker never reaches that worker's pay (the worker is under-paid, or the farmer pays outside the app with no record); or, without the present-day exclusion, the same day is paid twice — once as an attendance day and again as diary labour; or a link to another farmer's worker would let one farmer's diary inflate, or probe for, another farmer's payroll.

**Test contract.** (`apps/api/src/modules/workforce/workforce.test.ts` unit, `apps/api/src/modules/farm-diary/farm-diary.test.ts` unit, `apps/api/src/modules/farm-diary/farm-diary.payroll-link.db.test.ts` db)
- `BR-273` `computeWorkerPay`: diary labour added on a non-attendance day for a daily worker; not added on a day the worker is present; added on a day with an attendance row `present = false`; two rows the same day both count; monthly worker unaffected; out-of-period and other workers' rows ignored; advances subtract from the combined gross; `paidStatus` unchanged; a non-integer amount is refused.
- `BR-273` Payroll summary items carry `diaryLabourPaise` inside `grossPaise`; the workforce summary's payroll due and the payout guard use the combined figure.
- `BR-273` Link validation: own registered worker accepted; another farmer's, unknown and removed worker all the same `422` on `body.workers.<i>.workerId`; typed rows stay `workerId: null`; PATCH replace checked the same way; admin on-behalf checked against the target farmer and audited with `workerId`.
- `BR-273` (db) Migration `0236_diary_worker_link.sql` Down/Up keeps existing rows unlinked, FK `ON DELETE SET NULL`, partial index on linked rows; the owner example (daily ₹800/day: Wednesday present + diary ₹445 → ₹800 only; Thursday no attendance + diary ₹445 → ₹445); a soft-deleted entry and an out-of-period entry do not count; rounding `5.5 h × 8901 = 48955.5 → 48956`; payout guard and audit use the combined figure.

### BR-274 — The farmer app's dropdown lists are admin-managed master lists; a farmer may type "Other" everywhere except species, and retiring an option never touches a farmer's record

| | |
|---|---|
| **Source** | Owner decision 2026-12-10 ("master lists like crop master for the farmer app dropdowns"). Extends BR-47 (livestock), BR-45 (retire, never delete, like the diary taxonomy) |
| **Status** | DERIVED |
| **Layer** | Migration `db/migrations/0237_catalog_options.sql` (`catalog_options`, seed, drops 0024's `livestock_animals_species_check`); API `modules/catalog-options/` (admin + farmer routes), `modules/livestock/` (species check) |
| **Scope** | Track 1 + Track 2 (Farmer app, Admin) |

**Rule.**
1. **One catalog.** `catalog_options` holds seven lists (`kind`): `LIVESTOCK_SPECIES`, `LIVESTOCK_BREED`, `PLANT_TYPE`, `TOOL`, `EQUIPMENT`, `MACHINERY`, `FUEL_TYPE`. Each option has a `name` (trimmed, 1..120), an optional Tamil `nameTa`, a `sortOrder` (0..100000) and `isActive`.
2. **Kind / parent / code invariants** (enforced by the database as well as the API). A `LIVESTOCK_BREED` has exactly one parent, which must be a `LIVESTOCK_SPECIES`; no other kind has a parent. A `LIVESTOCK_SPECIES` has a `code` (UPPER_SNAKE, `^[A-Z][A-Z0-9_]{0,39}$`, unique); no other kind has one. `kind`, `parentId` and `code` never change after create. A name is unique within its (kind, parent) ignoring case — the same breed name may exist under two species.
3. **Who manages it.** Only `admin.catalog_options.manage` (Super Admin, TOHFA Admin): `GET /admin/catalog-options?kind=&parentId=&includeInactive=` (with `usageCount`), `POST /admin/catalog-options`, `PATCH /admin/catalog-options/{id}` (name, nameTa, sortOrder, isActive). There is no delete: retiring is `isActive: false`, and a retired option can be reactivated. Every create and update writes an `audit_log` row (`catalog_options.create` / `catalog_options.update`, entity `catalog_option`, before/after images) in the same transaction. A duplicate name is `409 CONFLICT` (also against a retired option: reactivate it instead). A breed without a species parent, or a `parentId` on any other kind, is `422 VALIDATION_FAILED` on `body.parentId`; a `parentId` filter on a list of a kind with no parent is `422` on `query.parentId`. Sending `kind`, `parentId` or `code` in a PATCH is `422` (the fields do not exist there).
4. **Species code.** The admin never types a code. A new species' code is derived from its name once at create (accents folded, every run of other characters to `_`, upper case; a name with no Latin letter or digit gives `SPECIES`, one starting with a digit is prefixed `SPECIES_`; cut to 34 characters) and made unique with `_2`, `_3` … against every code, retired species included. Renaming a species changes only its display name, never its code. The five seeded codes `CATTLE`, `BUFFALO`, `GOAT`, `POULTRY`, `SHEEP` are exactly the values the former fixed enum allowed.
5. **What the farmer sees.** `GET /farmers/me/catalog-options?kind=&parentId=` (`farmer.catalog_options.view`) returns ACTIVE options only, ordered by `sortOrder` then name (breeds listed without `parentId` are grouped by their species' own order). A retired species hides its breeds with it (the breeds keep their own flag). The response is an allow-list: `id, kind, parentId, code, name, nameTa` — no counts, no state, no audit fields.
6. **"Other" is typed text — except species.** Farmer records hold text, never an id of this table (no foreign key): breed (`livestock_animals.breed`), plant type (`tree_plantings.species_name`), tool / equipment / machinery name (`farm_assets.name`) and fuel type (`farm_assets.fuel_type`) stay free text, so the app fills them from the list or lets the farmer type "Other". Species is the exception: `livestock_animals.species` must be the `code` of an ACTIVE `LIVESTOCK_SPECIES`, checked by the service on create and on a CHANGE of species (farmer and admin on-behalf paths alike); an unknown and a retired code get the same `422 VALIDATION_FAILED` on `body.species`.
7. **Retire never touches records.** Retiring, renaming or re-ordering an option never updates a farmer record. An animal whose species is retired later stays readable and listable (and filterable by that code), and stays editable as long as its species is not changed (re-sending the stored species is not a change); it cannot be moved TO a retired species.
8. **Usage count.** `usageCount` (admin list and write responses) is how many live (not soft-deleted) farmer records carry the option's text, ignoring case and surrounding spaces: animals by species code; animals of the breed's species by breed; tree plantings by species name; farm assets of the same category by name; farm assets of any category by fuel type. Animals count whatever their lifecycle status. Computed by one grouped query per list, never per option.
9. **A species with no special handling.** The API has no species-specific branch (production logs, lifecycle events, health, breeding, feed and housing records accept every species alike), so an admin-added species works on every livestock endpoint exactly as a seeded one.

**Failure mode if unenforced.** A hard-coded list that only a developer can extend; a species code that changes on rename and silently re-labels every animal carrying it; a farmer's record rewritten or orphaned when an admin tidies a list; a breed attached to a plant; an admin-added species rejected by the old database CHECK; a typo species ("COW", "Cattle") stored next to `CATTLE` and splitting every herd count.

**Test contract.** (`apps/api/src/modules/catalog-options/catalog-options.test.ts` unit, `apps/api/src/modules/catalog-options/catalog-options.db.test.ts` db, `apps/api/src/modules/livestock/livestock.test.ts` unit, `apps/api/src/modules/livestock/livestock.species-catalog.db.test.ts` db, `apps/api/src/rbac/rbac.test.ts`)
- `BR-274` Species code derivation (UPPER_SNAKE, Tamil-only → `SPECIES`, leading digit prefixed, length cap, `_2`/`_3`).
- `BR-274` Schemas: kind required, `includeInactive` default false, name trimmed 1..120, no `code`/`isActive` on create, PATCH refuses `kind`/`parentId`/`code` and an empty body.
- `BR-274` Admin service: list passes filters and returns the strict shape with `usageCount`; breed without species parent and parent on a non-breed `422`; duplicate name `409` (ignoring case, also against a retired option, also when the unique index wins a race); same breed name under two species allowed; species code derived, `_2` when taken; sortOrder appended; audit rows on create and update (before/after/changedFields); unknown id `404`; rename of a species keeps its code; retiring a species keeps but hides its breeds.
- `BR-274` Farmer read: active only, sorted, allow-list keys exactly; breed filter by species; `parentId` on another kind `422`.
- `BR-274` (db) Seed: species codes equal the former enum, breeds under the right species, every list filled, every species already stored on an animal is an active catalog species; migration Down/Up/Up round-trip (Down restores the old CHECK as `NOT VALID`, Up drops it, re-running Up duplicates nothing and keeps admin edits, Up attaches a touch trigger to `catalog_options` only); table invariants (kind, parent, code, format, uniqueness, immutability, no delete of a species with breeds); create/409/422/audit on PostgreSQL; `usageCount` deltas per list; retire hides from the farmer list, keeps in the admin list, leaves animals untouched; farmer order; HTTP matrix (admin routes: Super/TOHFA Admin only, everyone else `403`, missing `kind` `422`; farmer list: farmer `200`, customer and warehouse admins `403`; anonymous `401`).
- `BR-274` Livestock: any UPPER_SNAKE code passes the schema, other shapes `422`; seeded and admin-added active species accepted; unknown and retired species `422 body.species` on create (farmer and admin on-behalf) with nothing stored; an animal with a since-retired species stays readable, listable and editable without changing species; changing TO an unknown or retired species `422`.
- `BR-274` RBAC: `admin.catalog_options.manage` all for SA/TOHFA Admin, none for everyone else; `farmer.catalog_options.view` own for FARMER, view for FARMER_ADMIN, all for SA/TOHFA Admin, none for warehouse admins and customers.

---

### BR-280 — Market pricing lists join crop category metadata, filter by categoryId, and page with opaque keyset cursors

| | |
|---|---|
| **Source** | Owner request 2026-12-10 (Market & Pricing; brief 18 `18-market-pricing-brief.md` S1, owner decision D18 pending confirmation) |
| **Status** | DERIVED |
| **Layer** | `apps/api/src/modules/pricing/` (`pricing.schema.ts`, `pricing.repo.ts`, `pricing.service.ts`), `apps/api/src/http/keysetCursor.ts` |
| **Scope** | Track 1 |

**Rule.**
1. `GET /fair-prices`, `GET /fair-prices/history`, and `GET /retail-prices` join `crop_master` → `categories` and include `categoryId`, `categorySlug`, and `categoryName` on each item (`FairPrice` / `RetailPrice`), plus signed `imageUrl` and `iconKey` on `FairPrice`.
2. `GET /fair-prices` and `GET /retail-prices` accept optional `categoryId` (UUID, else `422 VALIDATION_FAILED`).
3. All three list endpoints use opaque base64url keyset cursors (`CURSOR_TAGS.pricingFair`, `CURSOR_TAGS.pricingRetail`, `CURSOR_TAGS.pricingHistory`) matching their exact SQL `ORDER BY` (`(cm.name ASC, grade ASC, id DESC)` or `(effective_from DESC, id DESC)`). Passing a raw UUID or cursor from another list returns `422 VALIDATION_FAILED` on `query.cursor`.

**Failure mode if unenforced.** The admin price screens cannot group or filter ceilings by category, so the Super Admin scrolls every crop to find one; a page cursor that does not match the sort order skips or repeats ceilings between pages, so a crop silently disappears from the list and is never re-priced; a cursor from another list is accepted and returns the wrong page instead of an error.

**Test contract.** (`pricing.lists.test.ts`, `pricing.lists.db.test.ts`)
- `BR-280a` `listFairPrices` and `listRetailPrices` include `categoryId`, `categorySlug`, `categoryName`.
- `BR-280b` `?categoryId=` filters rows and rejects non-UUID with `422`.
- `BR-280c` 45 ceilings walked at `limit=20` across random UUIDs (and 25 history rows at `limit=10`) return every row exactly once in deterministic order.
- `BR-280d` Malformed `cursor` returns `422 VALIDATION_FAILED` (`errors['query.cursor']`).
- `BR-280e` `effectiveOn` selects the window active on that date.

---

### BR-281 — Bulk fair price preview & apply uses crop.supportedGrades, exact integer percentage rounding, configurable bounds, and full auditability

| | |
|---|---|
| **Source** | Owner request 2026-12-10 (Market & Pricing bulk update; brief 18 `18-market-pricing-brief.md` S2 and fix brief 20, owner decisions D1–D11, D16–D17, D19 pending confirmation) |
| **Status** | DERIVED |
| **Layer** | Migration `db/migrations/0240_pricing_bulk_config.sql`; `@tohfa/shared-types` `applyPercentChange`; `system-config.service.ts`; `apps/api/src/modules/pricing/` |
| **Scope** | Track 1 |

**Rule.**
1. **Exact integer percentage math (`BR-281a`).** `applyPercentChange(money, percentHundredths, roundingPaise)` computes half-up rounding in `BigInt` paise and clamps to a minimum of `roundingPaise` (`> 0`).
2. **Configurable bounds & rounding (D2, D3, D19).** `system_config` keys `pricing.bulk_rounding_paise` (`{1, 50, 100}`, default `100`), `pricing.bulk_max_increase_pct` (whole integer `1..100`, default `100`), and `pricing.bulk_max_decrease_pct` (whole integer `1..100`, default `50`) are editable in `EDITABLE_BUSINESS_KEYS`.
3. **Preview (`POST /fair-prices/bulk/preview`).** Active crops × sellable `crop.supportedGrades` (`GRADE_1`..`GRADE_3`, never `REJECT`), ordered by `categories.sort_order`, `crop_master.name`, `grade`. Computes percent ceilings with optional manual overrides, flags `READY` / `NO_BASIS` / `SAME_DATE_EXISTS` / `SCHEDULED_CONFLICT`, and reports `warnings`: `retailAbove`, `listingsAbove`, and `customerPriceFollows`.
4. **Apply (`POST /fair-prices/bulk`).** Super Admin only (`BR-08`), atomic transaction, idempotent (`Idempotency-Key`), refuses `REJECT` (422), past `effectiveFrom` (`< getTodayKolkata()` with `PRICING_ALLOW_PAST_EFFECTIVE_DATE = false`, also on single `POST /fair-prices`) with 422, inactive/unknown crop with 422, server-recomputed `PERCENT` mismatch with 422, stale `basisFairPriceId` with 409, and same-date/future scheduled conflicts with 409. Writes per-item `before`/`after` audit rows plus one `fair_price_batch` summary row and returns `batchId`, `applied`, `items`, and `affectedRetailPrices` (`BR-09b`).
5. **The percentage is always rechecked (`BR-281i`).** Each item's source is `item.source`, else `PERCENT` when `mode` is `PERCENT`, else `MANUAL`. `percentHundredths` (integer hundredths of a percent) is required and bound-checked whenever any item's source is `PERCENT`, whatever `mode` says, and every `PERCENT` item is recomputed on the server. The audit `after.source` is that same effective source.
6. **Apply reports every bad row (`BR-281j`).** All rows are checked before anything is written. If any row has a validation error (unknown or inactive crop, unsupported grade, `PERCENT` mismatch, no basis for a percentage, past date, bad price), the answer is one `422` with every such row; otherwise, if any row conflicts (`SAME_DATE_EXISTS`, `SCHEDULED_CONFLICT`, `STALE_BASIS`), one `409` with every conflicting row. Both carry the RFC 9457 `errors` map keyed `body.items.<i>.<field>` and `meta.errors`; `meta.reason` stays the first row's reason. Nothing is written after a failed apply. The repo methods behind these checks are required, so a repo cannot silently skip them.
7. **The preview body is strict (`BR-281k`).** Unknown keys (top level, `filter`, override) are `422`; at most 20 `categoryIds`, 500 `cropIds` and 500 `overrides`; `percentHundredths` is an integer. Every override must match a preview row: an override for an unknown or inactive crop, an unsupported grade, a crop outside the filter, or a duplicate is `422` in the `errors` map (`body.overrides.<i>.cropId`), never silently ignored. The apply body stays non-strict for older clients.
8. **No signed URL on writes (`BR-281l`).** `POST /fair-prices` and the `POST /fair-prices/bulk` items return `imageUrl: null`, also on an idempotent replay, and the image signer is not called on a write; the GET lists and the preview keep the crop-master picture.
9. **Single `POST /fair-prices` refuses `0.00` and sub-paise prices** with `422` on `body.ceilingPrice` (formerly `0` hit the database check as a `500`, and `1.005` was silently rounded by `numeric(12,2)`).

**Failure mode if unenforced.** A phone sends a ceiling labelled "−10 %" that is really −15 % and the server stores it, because the percentage was only rechecked when `mode` said so; an apply that fails on its first bad row hides every other bad row, so the admin fixes one row per attempt; a preview silently ignores a typo'd override, so the admin approves a price they never saw; a half-applied batch, or an audit row for a batch that rolled back, leaves ceilings that nobody can reconcile; a stale signed picture URL is replayed from the idempotency record and breaks.

**Test contract.** (`pricing.percent.test.ts`, `pricing.bulk.test.ts` unit with a mocked repo, `pricing.bulk.db.test.ts` db)
- `BR-281a` Exact rounding, clamp, non-integer errors, and near-limit `BigInt` precision.
- `BR-281b` / `BR-281c` / `BR-281d` Preview crop/grade scope, bounds, overrides, status flags, retail/listing/customer warnings; rows ordered by category `sort_order`, crop name, grade; `UNCHANGED` when rounding gives the same price, not counted as ready; a soft-deleted listing is not counted in `listingsAbove`.
- `BR-281e` / `BR-281f` / `BR-281g` Apply past-date & `REJECT` 422, unknown/inactive crop 422, same-day, scheduled & stale basis 409, `PERCENT` mismatch 422, before/after + batch audit rows, idempotent replay writes once (row and audit counts); `fair_prices` and `audit_log` counts unchanged after a failed apply (past date, same date, scheduled, stale basis, `PERCENT` mismatch, `REJECT`, unknown crop); single `POST /fair-prices` refuses `0.00` and `1.005` with 422.
- `BR-281h` `system_config` override validation & live effect on preview; fallback bounds when the config rows are missing.
- `BR-281i` A `PERCENT` item with a wrong price and no `mode` is 422 on `body.items.<i>.ceilingPrice`; a `PERCENT` item without `percentHundredths` is 422 on `body.percentHundredths`; `mode: MANUAL` with a `PERCENT` item is still rechecked.
- `BR-281j` A batch with an unknown crop, a same-date row and a stale-basis row is 422 first (`body.items.1.cropId`); with the crop fixed, one 409 lists both conflicting rows in `errors` and `meta.errors` (with `reason`); `createFairPrice` is never called.
- `BR-281k` Unknown keys, 21 categoryIds / 501 cropIds / 501 overrides, a non-integer percentage, an unmatched override and a duplicate override are all 422 with an `errors` map.
- `BR-281l` Single and bulk writes, and their replays, return `imageUrl: null`; the signer is not called on a write.

---

### BR-282 — Price windows expire inclusively at the end of effective_to

| | |
|---|---|
| **Source** | Owner request 2026-12-10 (Market & Pricing; brief 18 `18-market-pricing-brief.md` S3 and fix brief 20 F1, F11) |
| **Status** | DERIVED |
| **Layer** | Migration `db/migrations/0241_price_window_inclusive_end.sql` (`fair_prices_range_chk`, `retail_prices_range_chk`, `fair_prices_no_overlap`); `apps/api/src/modules/pricing/` (`pricing.service.ts` `getTodayKolkata`, 409 mapping), `apps/api/src/modules/catalog/catalog.repo.ts`, `cart/cart.repo.ts`, `sales/sales.repo.ts` |
| **Scope** | Track 1 |

**Rule.**
1. Because closing an old `fair_prices` or `retail_prices` window sets `effective_to = newEffectiveFrom - 1 day`, `effective_to` is the last day in force: the closing window remains active throughout its `effective_to` date. Catalog, cart, and sales queries check `(effective_to IS NULL OR effective_to >= today)`.
2. A price window may be one day long (`effective_to = effective_from`); a new window may start the day after the current one started. The database rules use the same inclusive meaning (`effective_to >= effective_from`, and the fair-price overlap guard on `daterange(effective_from, effective_to, '[]')`). A same-date window (`SAME_DATE_EXISTS` in bulk, `CONFLICT` on single and retail), a window before a scheduled later one, and a race lost to a concurrent write (`23505` / `23P01` / `23514`) are `409 CONFLICT`, never `500`; `23503` is `422`.
3. The active-today check uses the Asia/Kolkata day. "Today" for every price-window reader (catalog, cart, sales, pricing, counter-offers) is `getTodayKolkata()` from `pricing.service.ts` (listings use their identical `listings.service.ts` copy), passed to SQL as a bound `date` parameter; never `CURRENT_DATE` or `now()::date`, which are the database session's (UTC) day.

**Failure mode if unenforced.** On the last day of a window the old price vanishes a day early and the catalog falls back to a wrong price; "apply today, then set tomorrow" fails with a `500` because the one-day window breaks the database check; and if any reader uses the database's UTC day, then between 00:00 and 05:30 IST after every price change the catalog and cart still show (and the cart charges) yesterday's price while sales and the pricing screens already use the new one: the customer sees a different price from sales for 5.5 hours after each change.

**Test contract.** (`pricing.window-expiry.db.test.ts`, `pricing.window-oneday.db.test.ts`, `pricing.window-ist-today.db.test.ts` db; `pricing.test.ts` unit)
- `BR-282a` Retail window with `effective_to = today` (next starting tomorrow) is used by catalog and cart today.
- `BR-282b` Fair-price ceiling with `effective_to = today` (with no retail price) is used by catalog, cart, and `salesRepo.activePrice` today.
- `BR-282c` Ceiling A starts today; `POST /fair-prices` (and `POST /fair-prices/bulk`) from tomorrow succeeds and A becomes a one-day window ending today; a same-day start is 409 (`SAME_DATE_EXISTS` in bulk, `CONFLICT` on single), a start before a scheduled one is 409 (`SCHEDULED_CONFLICT` in bulk).
- `BR-282d` Retail R starts today; `POST /retail-prices` from tomorrow is 201 and R ends today; a second retail on the same date is 409, not 500.
- `BR-282e` After BR-282c, `GET /fair-prices?effectiveOn=today` returns A, `effectiveOn=tomorrow` the new row, and the catalog price today is A's.
- `BR-282f` (unit, mocked repo) A `23514` from `createFairPrice` / `createRetailPrice` is 409 `CONFLICT`, never 500.
- `BR-282g` With the clock at 02:00 IST (20:30 UTC the previous day) and a window starting today (IST), catalog (list, search, featured, detail, grades), cart and sales all return the new price, not the one that ended yesterday.

---

### BR-283 — The API never invents a customer price: retail price, else the ceiling, else not sold

| | |
|---|---|
| **Source** | Owner decision 2026-12-11 ("yes remove the 50 fallback") |
| **Status** | DERIVED |
| **Layer** | Server: `apps/api/src/modules/catalog/catalog.repo.ts` (`CUSTOMER_PRICE_SELECT`, `PRICED_CONDITION` in list, search, featured, detail and grades), `apps/api/src/modules/cart/cart.repo.ts` (`findActiveRetailPrice`), `apps/api/src/modules/cart/cart.service.ts` (`requireCustomerPrice`) |
| **Scope** | Track 1 (Customer app) |

**Rule.**
1. The customer price of a crop+grade is the live retail price (`retail_prices`) for that crop and grade. If there is none, it is the live fair-price ceiling (`fair_prices`) for that crop and grade; this fallback stays (the admin bulk screen says "Customer price follows this ceiling"). "Live" is the BR-282 window on the Asia/Kolkata day (`getTodayKolkata`, BR-282g).
2. If there is neither, the crop+grade is NOT sold. There is no third fallback: the API never invents a price (it used to use a hard-coded `'50.00'`, which broke root `CLAUDE.md` §2.2 and §2.7).
3. The catalog leaves an unpriced crop+grade out of the product list, search, featured products and the product detail with its variants. A crop whose stocked grades are all unpriced is not shown at all (not in stock, not as `RESTOCKING_SOON`), and its detail is the ordinary `404 NOT_FOUND`. Other priced grades of the same crop still sell.
4. The cart refuses an unpriced crop+grade on `POST /cart/items` and `PUT /cart` with `404 NOT_FOUND` and `meta.reason: PRICE_NOT_SET` (plus `productId`, `grade`), before any stock is reserved or any line written. 404, not a new code: to the customer it is the same as a delisted product, the customer app already shows "no longer available" and refreshes on a 404, and reorder (BR-162) already reports `NOT_FOUND` as `DELISTED`.
5. Counter sales (`sales.repo.ts`) already follow the same rule (unpriced stock is left out of the product list and a quote/sale is `409 CONFLICT`); unchanged.

**Failure mode if unenforced.** Any crop that is stocked before the Super Admin sets a price is shown and sold to customers at a made-up Rs 50/kg. A Rs 600/kg spice goes out at Rs 50, and a Rs 20/kg vegetable is overcharged, with nothing in the price tables to explain the amount on the invoice.

**Test contract.** (`catalog/catalog.unpriced.db.test.ts` db; `cart/cart.unpriced.test.ts` unit)
- `BR-283a` Catalog list: a crop with stock but no retail price and no ceiling is absent (neither `IN_STOCK` nor `RESTOCKING_SOON`); ceiling-only shows the ceiling; retail wins over the ceiling; per grade, a priced GRADE_1 shows while the unpriced GRADE_2 of the same crop does not.
- `BR-283b` Catalog search leaves out the unpriced product the same way.
- `BR-283c` Featured products never include an unpriced product.
- `BR-283d` Product detail of an unpriced product is `404 NOT_FOUND`; priced ones show their price; `variants` list only priced grades.
- `BR-283e` `cartRepo.findActiveRetailPrice` returns no price (never `50.00`) when there is neither a retail price nor a ceiling.
- `BR-283f` `POST /cart/items` and `PUT /cart` for an unpriced product are `404 NOT_FOUND`, `meta.reason PRICE_NOT_SET`; no cart line and no reserved quantity are written.
- `BR-283g` A ceiling-only product goes into the cart at the ceiling.
- `BR-283h` (unit, fake repo) The cart refusal happens before any allocation lookup, reservation or line write.
- `BR-283i` (`catalog/catalog.price-sort.db.test.ts` db) `PRICE_ASC` / `PRICE_DESC` sort the customer price as a number, not text: 9.50, 50.00, 100.00 ascending and the reverse descending (text order was `100.00`, `50.00`, `9.50`); paging with limit 1 and 2 walks all three in that order, none skipped or repeated. `pricePerKg` is still returned as the same string.

---

### BR-290 — The TOHFA Calendar shows, per month, which crops to sow, which are in harvest season and which of the farmer's own plantings are due, computed from the crop master and the farmer's own plantings; crop detail adds stages, today's ceiling and the k-anonymous community count

| | |
|---|---|
| **Source** | Owner request 2026-12-10 ("TOHFA Calendar should also show crop-wise data and we want some more details"); brief 19 (`19-tohfa-calendar-crop-wise-brief.md`), owner decisions T1–T7; D1–D14 pending (recommended defaults implemented) |
| **Status** | DERIVED |
| **Layer** | Server (item 1): migration `db/migrations/0245_growth_pattern_perennial.sql`, `apps/api/src/modules/crops/` (`crops.repo.ts` farmer `listCropMaster`, `crops.schema.ts` `farmerCropMasterResponse`, `crops.service.ts`). Mobile (items 2–6): `apps/mobile/src/roles/farmer/screens/dashboard/tohfaCalendarLogic.ts` and the TOHFA Calendar screens |
| **Scope** | Track 1 (Farmer app) |

**Rule.**
1. **`isPerennial` (server).** `GET /farmers/me/crop-master` carries `isPerennial: boolean` on every item: `COALESCE(crop_growth_patterns.is_perennial, false)` through the crop's `growth_pattern_key` (true for the `perennial_tree` pattern today; false for a crop with no pattern or a pattern not marked perennial). `is_perennial` is data on the pattern row, not a code constant. Only the boolean is exposed: `growthPatternKey` and the other BR-257 admin-only fields (`family`, `classification`, `variety`, `suitableZones`, `suitableSoils`, `notes`) and `createdByName` never reach the farmer, and the admin crop-master shapes are unchanged. No new endpoint and no new permission: everything else the calendar needs is already readable by a farmer.
2. **What `season_months` means (D1, pending).** For a non-perennial crop, `season_months` are its sowing months. For a perennial crop they are its harvest season: it has no sowing months and its harvest months are not shifted by `duration_days`. Switch `TOHFA_CALENDAR_DEFAULTS.perennialSeasonIsHarvest` (default true).
3. **Duration text (D2).** `duration_days` is trimmed and lower-cased and accepted only as `^(\d{1,4})\s*(days?)?$` (one value) or `^(\d{1,4})\s*(-|–|to)\s*(\d{1,4})\s*(days?)?$` (a range), with integers 1–3650 and min ≤ max. Anything else is null ("Days to harvest not set"); it is never guessed.
4. **Harvest months (D3).** `offset(days) = round(days × 12 / 365)` months; a non-perennial crop's harvest months are every sowing month shifted by every offset from `offset(minDays)` to `offset(maxDays)`, wrapping the year (months 1–12).
5. **The farmer's own harvest date (D4).** `HARVESTED` → `actualHarvestOn`, else `expectedHarvestOn`; `PLANNED` / `GROWING` → `expectedHarvestOn`, else `plantedOn + minDays` marked estimated, else none; `FAILED` is never shown. A planting is in a month by its `YYYY-MM` date prefix (no time-zone shift). Harvested plantings are kept for `TOHFA_CALENDAR_DEFAULTS.harvestedLookbackDays` (365) days.
6. **Community figure only as released (T5).** The crop detail shows how many farmers grow the crop only from that crop's own `byCrop` row of the BR-136 summary; when the server withholds it, the screen says not enough farmers yet (naming `minGroupSize`). The phone never derives a withheld figure, never shows `totals` or `other` there, and no new community aggregate (no "harvesting this month") exists.

**Failure mode if unenforced.** The calendar advises a farmer to sow coffee, pepper or orange in their picking months; a "90 - 120 days" or "3 months" text becomes a wrong harvest month; the growth-pattern key or another admin-only crop field leaks to the farmer app; a community count withheld by k-anonymity is rebuilt on the phone from totals, re-identifying a farmer (BR-136).

**Test contract.** (`apps/api/src/modules/crops/crops.perennial.test.ts` unit, `apps/api/src/modules/crops/crops.perennial.db.test.ts` db, `apps/mobile/src/roles/farmer/tests/tohfa_calendar_logic.test.ts`, `tohfa_calendar_crops.test.tsx`, `tohfa_calendar_crop_detail.test.tsx`, `tohfa_calendar_guards.test.ts`)
- `BR-290a` (unit, mocked repo) The farmer crop-master items carry `isPerennial` (true / false; false when the row does not know, never absent) and `durationDays`, and no `growthPatternKey`, `family`, `variety`, `suitableZones`, `suitableSoils`, `notes` or `createdByName`; the farmer schema requires `isPerennial` and the admin shape does not gain it.
- `BR-290b` (db) Migration 0245 marks exactly `perennial_tree` perennial; after the crop-detail seed the farmer list marks exactly Avocado, Black Pepper, Cardamom, Coffee, Orange, Passion Fruit, Peach, Pear and Plum `isPerennial: true` and every other crop false; a crop with no pattern, or on a pattern added without the flag, is false; marking another pattern perennial flips its crops (data, not code).
- `BR-290c` Duration parsing (single values, ranges with `-`, `–`, `to`; null for empty, "3 months", "0 days", reversed ranges, over 3650).
- `BR-290d` Month offsets and harvest months, with year wrap, perennials under both switch values, 12-month crops, ranges, null durations and bad months.
- `BR-290e` The farmer's own harvest date (expected, estimated, actual, FAILED hidden, lookback).
- `BR-290f` The month view for December and June 2026 on the dev crop table, category filtering, `monthRuns` and `shiftYearMonth`.
- `BR-290g` The calendar screen's month picker, category chips, three sections, errors, refresh and navigation; the community section unchanged.
- `BR-290h` The crop detail: season strip, stages, prices per grade, community released / not released / unavailable, own plantings; `BR-290h: never derives a withheld community figure`.

**Open owner items.** D1 (the meaning of `season_months`, and the research disputes the stored months of pear, potato and passion fruit, `docs/crop-data-sources.md`), D5–D14 (month-view sections, community on the month view, month range, layout, price rows, colours, names, stages, own plantings, days text) are implemented as the recommended defaults and await the owner. New Crop's `DEFAULT_MATURITY_DAYS = 75` still sets every crop's expected harvest to planted + 75 days instead of the crop's `duration_days` (follow-up, not done here).

### BR-291 — The TOHFA Calendar month also lists the TOHFA platform events for that month, read from the existing farmer calendar endpoint

| | |
|---|---|
| **Source** | Owner request 2026-12-10 (brief 19, M4, default accepted: platform events included); builds on BR-58 (`GET /farmers/me/calendar`, permission `farmer.calendar.view_own`) |
| **Status** | DERIVED |
| **Layer** | Mobile only: `apps/mobile/src/roles/farmer/api/calendar.ts`, `screens/dashboard/tohfaCalendarLogic.ts`, `useTohfaCalendarCrops.ts`, `TohfaCalendarCropsSection.tsx`. No server change: BR-58 already returns published events for ALL or FARMER audiences |
| **Scope** | Track 1 (Farmer app) |

**Rule.**
1. The chosen month is requested from `GET /farmers/me/calendar` with `from` = its first day and `to` = its last day.
2. Only items of kind `PLATFORM_EVENT` are shown, in date order then start time. Harvest items from that endpoint are ignored, because the crop lists already show harvests.
3. Event titles are shown exactly as the admin typed them; only the event type label is translated.
4. A failure to load events never hides the crop lists (the events block shows its own error).

**Failure mode if unenforced.** Events from another month appear on the wrong month, harvests are listed twice, or an events error blanks the whole crop calendar.

**Test contract.** (`apps/mobile/src/roles/farmer/tests/tohfa_calendar_logic.test.ts`, `tohfa_calendar_crops.test.tsx`)
- `BR-291a` Only platform events are kept, in date then start-time order; October 2026 lists the three seeded events.
- `BR-291b` Each month is asked with its first and last day.
- `BR-291c` An events error does not hide the crop lists.

**Open owner items.** None beyond brief 19 D1–D14.

### BR-292 — The TOHFA Calendar shows the chosen month as a 7-column day grid, marks the days that carry the farmer's own harvests or TOHFA events, and lists one day's items when the farmer taps it

| | |
|---|---|
| **Source** | Owner request 2026-12-10 ("we need calendar view": a real month grid with day numbers, today highlighted, a marker on days that have something, tap a day to see that day's items, not only the lists of BR-290 / BR-291) |
| **Status** | DERIVED |
| **Layer** | Mobile only: `apps/mobile/src/roles/farmer/screens/dashboard/tohfaCalendarGrid.ts` (pure grid and day logic), `TohfaCalendarMonthGrid.tsx`, `TohfaCalendarCropsSection.tsx`, `useTohfaCalendarCrops.ts`. No server change, no new endpoint or permission: the markers come only from data BR-290 / BR-291 already load |
| **Scope** | Track 1 (Farmer app) |

**Rule.**
1. **One month, one source.** The grid shows the month chosen in the BR-290 month picker (D7: today's Asia/Kolkata month ±12). It has no month state of its own; prev / next / "This month" move the picker and the grid together, and moving the month clears a selected day.
2. **Shape.** Always 6 weeks × 7 days (42 cells), Sunday first, as the farm diary calendar and the shared date picker already do. Leading and trailing cells show the neighbouring months' day numbers, dimmed, without markers and not tappable. Month lengths follow the Gregorian calendar (28 / 29 / 30 / 31 days; February has 29 days in a year divisible by 4, except century years not divisible by 400). Dates are calendar dates (`YYYY-MM-DD`, UTC arithmetic, no device time-zone shift).
3. **Today.** The cell whose date equals today in Asia/Kolkata (the same `todayInKolkata` helper as BR-290) is highlighted, and its accessibility label says "today".
4. **Markers.** A day carries (a) a filled dot when one of the farmer's own plantings is due to be harvested that day (BR-290 item 5 date, including "estimated"), and (b) a ring when a TOHFA platform event of BR-291 falls on it. Dot and ring differ in shape, not only in colour, and use existing colour tokens only. There is no per-day sowing marker: sowing is month-level (BR-290 item 2). The grid shows all of the farmer's harvests of the month whatever category chip is chosen (the chips sit below the grid and filter the lists below them).
5. **Day detail.** Tapping a day of the month lists that day's harvests (crop picture, name, plot, status, harvest date; tapping one opens the existing crop detail) and events (title as typed, type, time, place); a day with nothing shows a short message. Tapping the same day again, or "Show whole month", returns to the month lists. Every day cell has an accessibility label with the date and the number of items on it.
6. **Loading and errors.** The grid appears only once the crop master has loaded (the BR-290 loading and error states are unchanged). Harvest markers wait for the plantings, event markers for the events; a failure of either keeps the grid and shows that part's own error with Retry in the day detail.

**Failure mode if unenforced.** A day grid that starts on the wrong weekday or drops 29 February puts a harvest or a workshop on the wrong day; markers told apart by colour alone are lost on a phone in sunlight or to a colour-blind farmer; a second month state lets the grid and the lists show different months.

**Test contract.** (`apps/mobile/src/roles/farmer/tests/tohfa_calendar_grid_logic.test.ts`, `tohfa_calendar_grid.test.tsx`)
- `BR-292a` The 6 × 7 grid: 42 cells, Sunday first, seven consecutive days per row, leading / trailing days of the neighbouring months (December 2026 runs from 29 Nov 2026 to 9 Jan 2027; February 2026 starts on a Sunday with no leading day).
- `BR-292b` Month lengths: 31 / 30 / 28 days, 29 in February 2028 and 2000, 28 in February 2100; the year wraps in the leading and trailing days.
- `BR-292c` Items by day: harvests and events keyed by their own date, only days inside the month, harvests before events, and the per-day count.
- `BR-292d` The screen: 42 cells for December 2026 and February 2028, 10 Dec 2026 highlighted as today, harvest dots on 14 and 29 Dec 2026, event rings on 25, 28 and 30 Oct 2026, no sow marker, and accessibility labels with date and count.
- `BR-292e` Tapping a day shows its items (a harvest row opens the crop detail; an event shows its time and place; an empty day shows the message); tapping it again or "Show whole month" returns to the month lists; changing the month through the picker updates the grid and clears the day; the loading and error states are unchanged.

**Open owner items.** Design pending (no owner design for the grid; built from the farm diary calendar's grid look and existing tokens). Sunday-first follows the app's existing calendars; confirm. The grid ignores the category chip (item 4); confirm.

### BR-293 — The TOHFA Calendar month lists ("Your harvests", "Good to sow", "Harvest season") are accordions: a tappable header with title, count and chevron opens and closes each list

| | |
|---|---|
| **Source** | Owner request 2026-12-10 ("accordion type button": each of the three month lists of BR-290 is a header the farmer taps to open or close it; no "also sowing / also harvesting" label on a crop, a crop may sit in both lists) |
| **Status** | DERIVED |
| **Layer** | Mobile only: `apps/mobile/src/roles/farmer/screens/dashboard/TohfaCalendarCropsSection.tsx` (header and body), `useTohfaCalendarCrops.ts` (`TOHFA_CALENDAR_DEFAULT_OPEN`, open state, reset on month change). No server change, no new endpoint, permission or colour |
| **Scope** | Track 1 (Farmer app) |

**Rule.**
1. **Header.** Each of "Your harvests", "Good to sow" and "Harvest season" (BR-290) has one header row: the existing section title, a count badge and a chevron (down when closed, up when open). The whole row is one button of at least the minimum touch size (`MIN_TOUCH_TARGET`), with `accessibilityRole` button, `accessibilityState.expanded` and an accessibility label giving the title, the count and open / closed (translated).
2. **Count.** The badge shows the number of rows the list holds for the chosen month and category, the same rows as before (December 2026 for the dev farmer: 2 own harvests, 17 to sow, 13 in harvest season). "Your harvests" shows no number while the plantings are loading or failed.
3. **Body.** The list (rows, empty message, loading and error with Retry, the "some crops could not be loaded" note) is mounted only while the section is open. An empty list keeps its header with 0 and shows its existing empty message when opened; no section is hidden because it is empty. "Your harvests" is still hidden when the farmer has no plantings at all (BR-290 D5). No animation (the app uses no LayoutAnimation) and no new dependency.
4. **Default.** `TOHFA_CALENDAR_DEFAULT_OPEN`: "Your harvests" open, "Good to sow" and "Harvest season" closed, whatever the category chip. One constant; pending owner confirmation.
5. **State.** The open / closed choice is kept while the category chip changes and while a day of the grid is shown, and is reset to the default when the month changes (previous, next, "This month").
6. **Not an accordion.** The TOHFA events block (BR-291) and the day list of a tapped grid day (BR-292 item 5) are unchanged. A crop in both "Good to sow" and "Harvest season" is listed in both, with no extra label.

**Failure mode if unenforced.** The three long lists push everything below them off the screen; a header that is only a label (not a button), or one without its expanded state, cannot be opened or understood with a screen reader; a choice that leaks into the next month shows a farmer a closed list they never closed; hiding an empty section makes the farmer think the list is missing rather than empty.

**Test contract.** (`apps/mobile/src/roles/farmer/tests/tohfa_calendar_accordion.test.tsx`; `tohfa_calendar_crops.test.tsx` opens the two closed lists through their headers before reading their rows)
- `BR-293a` Each header shows its title and count (fixture December 2026: 4 own, 17 sow, 13 harvest); "Your harvests" shows no count while plantings load.
- `BR-293b` Default: "Your harvests" open, the other two closed; `TOHFA_CALENDAR_DEFAULT_OPEN` equals that.
- `BR-293c` Tapping a header mounts and unmounts its body and rows; a closed section keeps header and count.
- `BR-293d` The open / closed choice survives a category chip and "All".
- `BR-293e` Previous, next and "This month" reset every section to the default (also when coming back to the same month).
- `BR-293f` Header: role button, at least `MIN_TOUCH_TARGET` high, `accessibilityState.expanded`, label with title, count and open / closed; the chevron changes with the state.
- `BR-293g` An empty section keeps its header with 0 and its empty message inside the body.
- `BR-293h` The day list has no accordion headers, and the month lists keep their state after "Show whole month".
- `BR-293i` The new strings exist in English and Tamil. The BR-290 source guards (`tohfa_calendar_guards.test.ts`) cover the changed files.

**Open owner items.** Which lists start open (item 4) is a default pending the owner. Design pending: no owner design for the header; it follows the farmer Help Center FAQ rows (title, chevron down / up, body shown only when open) with existing tokens and colours. The Tamil strings are best-effort and await a native review.

### BR-294 — The TOHFA Calendar keeps the farmer's place across the crop detail, shows each month only its own events, and its rows, buttons and season strip work by touch and screen reader

| | |
|---|---|
| **Source** | Independent review of BR-290–BR-293 (2026-12-10); owner: "fix it, proceed", "don't over engineer" |
| **Status** | DERIVED |
| **Layer** | Mobile only: `apps/mobile/src/roles/farmer/screens/dashboard/` (`useTohfaCalendarCrops.ts`, `TohfaCalendarScreen.tsx`, `TohfaCalendarCropsSection.tsx`, `TohfaCalendarMonthGrid.tsx`, `TohfaCalendarCropDetailScreen.tsx`, `useTohfaCalendarCropDetail.ts`, `CropSeasonStrip.tsx`, `tohfaCalendarLogic.ts`, `tohfaCalendarGrid.ts`, `tohfaCalendarText.ts`), `routes/farmRoutes.tsx`, `routes/routeParams.ts`, `utils/navigationSession.ts`. No server change, no new endpoint, permission or colour |
| **Scope** | Track 1 (Farmer app) |

**Rule.**
1. **Back keeps the place.** Opening a crop writes the calendar's month, category chip, open lists and tapped day into the calendar's own history entry (route params, in memory only, dropped with the history on sign-out); Back (button or Android) restores them. Leaving the calendar any other way clears it.
2. **Back reuses what was loaded.** The same history entry carries the crop master, the plantings and the month's events that were loaded at that moment. Within `TOHFA_CALENDAR_REUSE_MS` (2 minutes, one constant, a UI choice not a business threshold) they are shown again without a request; a list that was not loaded then, or anything older, is fetched as on a fresh open. Pull-to-refresh, Retry and a month change always fetch.
3. **Events belong to their month.** Loaded events remember their month and are shown only for it; a month without its own events yet shows loading, also during a pull-to-refresh.
4. **Refresh ends with its loads.** Pull-to-refresh stops only when its own crop-master, plantings and events loads have each settled once; a month change during it cannot end it early.
5. **Detail plantings.** The crop detail is told whether the calendar's plantings were loading, failed or loaded. Loaded: it uses them. Otherwise it loads them itself, showing loading while they come and the error with Retry only on failure.
6. **Touch size.** The month buttons, the detail back button, "This month", "Show whole month", every Retry and every grid day have a touch area of at least `MIN_TOUCH_TARGET` (hitSlop where the drawn size stays; Retry `minHeight`; a day cell is that high and as wide as its column plus the column gap).
7. **Screen reader and shape.** A crop row is read as name, category, sowing and harvest months and days to harvest; an own planting row as name, plot, status and harvest date (with "estimated"). Every Retry has the button role. The season strip marks sowing with a bar and harvest with a round dot (and the legend shows the same marks), so they differ by shape, not only colour.
8. **Plantings.** A planting returned by both the active and the harvested queries is listed once (the HARVESTED copy). A PLANNED / GROWING planting with no harvest date at all (no expected date and no planted date + known duration, e.g. its crop left the crop master) is listed in today's month after the dated rows as "No harvest date yet", and on no grid day. "Today" is read again on pull-to-refresh.

**Failure mode if unenforced.** Every Back from a crop throws the farmer to this month with lists closed and reloads everything; a refresh shows December's workshop under January; the spinner stops while lists are still loading; the detail says "could not load" while loading; small targets are missed outdoors; a screen reader hears only the crop name; a dateless planting vanishes.

**Test contract.** (`apps/mobile/src/roles/farmer/tests/tohfa_calendar_return.test.tsx`)
- `BR-294a` Back restores month, chip, open lists and a tapped day; the history helper stamps only the calendar's entry.
- `BR-294b` Fresh lists are reused with no request; after `TOHFA_CALENDAR_REUSE_MS`, and for plantings that were still loading, they are fetched.
- `BR-294c` During a refresh a new month shows loading, not the previous month's events.
- `BR-294d` A month change during a refresh does not stop the spinner before the crop master answers.
- `BR-294e` Detail plantings: loading placeholder then rows; error with a button-role Retry that loads; loaded ones used with no request.
- `BR-294f` Touch areas of the month buttons, chips, Retry buttons, grid days and the detail back button.
- `BR-294g` Row labels, Retry roles, strip marks by shape.
- `BR-294h` One row per planting, dateless plantings, today moved by a refresh after midnight in India.

**Open owner items.** The 2-minute reuse window and "dateless plantings appear in today's month" are defaults pending the owner. The plantings API has no date filter, so the harvested history is still fetched whole and the 365-day lookback is applied on the phone. "Today" is not re-read when the app returns from the background (only on refresh or reopening). The farmer's plot list is still read twice per plantings load. The new Tamil template string awaits a native review.

### BR-295 — Warehouse staff personal, contact, employment, bank and emergency details

| | |
|---|---|
| **Source** | Owner/user decision 2026-12-09: every input of the Super Admin mobile "Create account" form for warehouse staff must be persisted. Extends BR-83 (roster, masking, scope) and follows BR-53 (bank account: last 4 digits only) |
| **Status** | DERIVED — awaiting owner sign-off (field set, enums, employee-id uniqueness, DOB visibility, PII retention; see *Open contradictions* #39) |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-staff/` (`POST /admin/warehouse-staff`, `GET /admin/warehouse-staff/{id}`, `PATCH /admin/warehouse-staff/{id}`); `db/migrations/0246_warehouse_staff_profile_details.sql` |
| **Scope** | Track 1 |

**Rule.**
1. `POST /admin/warehouse-staff` additionally accepts, all optional and nullable (omitted or `null` is stored NULL; strings are trimmed and a blank or whitespace-only string is 422, never stored as `''`): `dateOfBirth` (a real `YYYY-MM-DD` date, not before 1900-01-01, not after today in Asia/Kolkata), `gender` (MALE, FEMALE, OTHER), `maritalStatus` (SINGLE, MARRIED, DIVORCED, WIDOWED), `guardianName` (1-120), `nationality` (1-60), `preferredLanguage` (`en`, `ta`: the app locales), `bloodGroup` (A_POS, A_NEG, B_POS, B_NEG, AB_POS, AB_NEG, O_POS, O_NEG), `altPhone` (same format as `phone`), `email` (at most 254, valid, stored lower-cased, NOT unique), `addressLine` (1-300), `state`, `district`, `city` (1-80 each), `pinCode` (`^[1-9][0-9]{5}$`), `idProofType` (AADHAAR, PAN, DRIVING_LICENSE, VOTER_ID, PASSPORT), `idProofName` (1-120, the name printed on the ID), `employeeId` (`^[A-Za-z0-9][A-Za-z0-9/_-]{0,29}$`), `employmentType` (FULL_TIME, PART_TIME, CONTRACT, TEMPORARY), `department` (1-80, free text: no department taxonomy is configured), and two nested objects: `bankAccount` {`accountHolderName`, `bankName`, `branchName` (1-120), `accountNumber` (9-18 digits), `ifsc` (upper-cased, `^[A-Z]{4}0[A-Z0-9]{6}$`), `accountType` (SAVINGS, CURRENT)} and `emergencyContact` {`name` (1-120), `relationship` (SPOUSE, PARENT, SIBLING, CHILD, FRIEND, OTHER), `phone`, optional `altPhone`, optional `address` (1-300)}. Invalid values are 422 `VALIDATION_FAILED` with per-field `errors`.
2. **ID number: see BR-298** (amended 2026-12-10 by owner/user request). Until then no ID number was accepted. Now `idProofNumber` is accepted on create and `PATCH`, validated against `idProofType`, and only its LAST 4 characters are stored and answered (`idProofNumberLast4`); a client-sent `idProofNumberLast4` is still an unknown key (422). Full or encrypted storage remains an open owner question.
3. **Bank account: last 4 digits only.** As BR-53 for farmers, the create path stores `account_number_last4` and writes `account_number` NULL; the service hands the repo the last 4 digits only, and no response of the create/detail/patch path carries more than `accountNumberLast4`. The number is never logged.
4. **Employee id** is unique case-insensitively among ACTIVE staff across all warehouses (partial unique index on `lower(employee_id)`); a deactivated holder frees it. A duplicate on create, on `PATCH`, or on reactivating a former holder is 409 `STAFF_EMPLOYEE_ID_TAKEN`.
5. The staff row, the optional bank account, the optional emergency contact and ONE `staff.create` audit row are written in a single transaction: if any insert fails nothing is kept. The audit row carries the masked BR-83 image plus `changedFields` naming the details provided (e.g. `dateOfBirth`, `bankAccount`), never a value.
6. `PATCH` takes the same scalars (`null` clears one); bank account and emergency contact are changed through their own routes, not `PATCH`. A real change audits the changed field NAMES only; a no-op `PATCH` writes nothing (BR-83g).
7. Permissions and scope are BR-83's: writes `admin.staff.manage`, reads `admin.staff.list_view`; Sub Warehouse Admin 403; cross-scope 404. **The list rows gain no field**: the details are returned only by the detail read (`GET /admin/warehouse-staff/{id}`) and as the result of `POST` and `PATCH`. The detail read shows the date of birth (and every other detail) only to a caller holding `admin.staff.manage` for the staff member's warehouse (Super Admin, Tohfa Admin, Main Warehouse Admin); any other holder of `admin.staff.list_view` (a Sub Warehouse Admin) gets the BR-84r limited shape (id, name, designation) since the owner decision of 2026-12-16.

**Failure mode if unenforced.** The form's inputs are silently dropped; a full bank account number or a government ID number is stored and later leaks; personal data appears in the staff list or an audit row; two active staff share an employee id; a failed bank insert leaves a half-created staff member.

**Test contract.** (`apps/api/src/modules/warehouse-staff/warehouse-staff.test.ts`)
- `BR-295a` Create body: every field and enum value accepted, trimming, email lower-cased, IFSC upper-cased, `null` accepted; bad enums, pre-1900 / impossible dates, PIN, email, phones, employee id, blank and over-long text, a client-sent `idProofNumberLast4`, unknown nested keys rejected (the `idProofNumber` cases moved to BR-298a).
- `BR-295b` Update body takes the same scalars, `null` clears each; bank, emergency contact and a client-sent `idProofNumberLast4` are not accepted on `PATCH`.
- `BR-295c` A date of birth after today (Asia/Kolkata) is 422 on create and `PATCH` before any write; today is accepted (mocked repo).
- `BR-295d` The employee-id unique violation is 409 `STAFF_EMPLOYEE_ID_TAKEN` on create, `PATCH` and reactivation; other unique violations are not relabelled (mocked repo).
- `BR-295e` The repo receives the bank account with the last 4 digits only (mocked repo).
- `BR-295f` Create stores every detail, the bank account (`account_number` NULL, last 4 kept) and the emergency contact; the detail read returns them; one audit row with field names and no value.
- `BR-295g` A failing bank-account or emergency-contact insert rolls back the staff row and its audit row.
- `BR-295h` Employee id: duplicate (other case, other warehouse) 409 on create and `PATCH`; INACTIVE rows not compared; free after deactivation; reactivating the old holder 409.
- `BR-295i` `PATCH` sets, changes and clears the scalars, audits changed names only, a repeat is a no-op; list rows carry no new field.
- `BR-295j` The database rejects a pre-1900 DOB, unknown enums, malformed PIN / email / phone / employee id, blank or over-long text and a non-4-digit last4.
- `BR-295k` Through the real router: 201 with every detail, detail GET returns them with last 4 only, list row unchanged, future DOB and an Aadhaar number of the wrong shape (BR-298, on `body.idProofNumber`, not echoed) 422, duplicate employee id 409 `problem+json`.

### BR-297 — Admin login account details: login email, alternate mobile, ID proof type and number (last 4 kept), one emergency number

| | |
|---|---|
| **Source** | Owner/user request 2026-12-09: in the Super Admin mobile "Create account" form, the "Application login" mode drops the middle name and the document uploads, and adds an alternate number, an email for login, the ID proof, and ONE emergency contact number. Follow-up the same day: the ID proof NAME was dropped and the ID proof NUMBER collected instead, stored as its last 4 only (BR-33 / BR-53 pattern). Follows BR-295 (staff details) for the ID line, BR-112 / BR-81 for the account itself |
| **Status** | DERIVED — awaiting owner sign-off (field set, who reads them, the ID-number question and what "email for login" should mean; see *Open contradictions* #40) |
| **Layer** | Server-side, `apps/api/src/modules/admin-accounts/admin-login-details.ts`, used by `POST /admin/accounts` (admin-accounts) and `POST /admin/sub-warehouse-admins` (warehouse-ops sub-admins); read by `GET /admin/accounts/{id}`; `db/migrations/0247_admin_login_account_details.sql`, `0248_admin_login_id_proof_number.sql` |
| **Scope** | Track 1 |

**Rule.**
1. Both create bodies (still strict) additionally accept, all optional and nullable (omitted or `null` is stored NULL; strings are trimmed; a blank string is 422, never stored as `''`): `email` (at most 254, valid, stored lower-cased), `altMobile` (E.164, same pattern as `mobile`), `idProofType` (AADHAAR, PAN, DRIVING_LICENSE, VOTER_ID, PASSPORT), `idProofNumber` (the full number, at most 40 characters as typed; see item 4), `emergencyContactPhone` (E.164). There is no name-on-ID field (an `idProofName` key is 422). Invalid values are 422 `VALIDATION_FAILED` with per-field `errors`. The API keeps `email` optional because other callers (the older Create Admin screen) do not send it; the mobile "Application login" form requires it.
2. Before any write: an `altMobile` equal to `mobile` is 422 on `body.altMobile`; an `idProofNumber` without `idProofType` is 422 on `body.idProofType` (a type without a number is allowed); a number of the wrong shape for its type is 422 on `body.idProofNumber`. No message echoes the number.
3. **Email uniqueness.** The email is stored on `users.email`. The existing partial unique index `uq_users_email_live` makes it unique case-insensitively among live (not soft-deleted) users of every type (customers included); a DISABLED account keeps its email. A violation is 409 `ADMIN_EMAIL_TAKEN` on `body.email`; the address is never echoed. A taken mobile stays 409 `CONFLICT` on `body.mobile`.
4. **ID proof number: collected, LAST 4 kept** (user decision 2026-12-09, following BR-33 `aadhaar_last4` and BR-53 `account_number_last4`, which keep the last 4 and no token or encrypted copy). The number is normalised (spaces and hyphens removed, upper case) and must match its type: AADHAAR `^[2-9][0-9]{11}$`, PAN `^[A-Z]{5}[0-9]{4}[A-Z]$`, DRIVING_LICENSE `^[A-Z0-9]{10,20}$`, VOTER_ID `^[A-Z]{3}[0-9]{7}$`, PASSPORT `^[A-Z][0-9]{7}$` (format only: no Aadhaar checksum, no issuer lookup). The service keeps its last 4 characters (`admin_profiles.id_proof_number_last4`, CHECK `^[A-Z0-9]{4}$`, needs a type) and discards the rest before any repo call: the full number is never stored, logged, written to an audit row or returned; responses carry `idProofNumberLast4` only. Full or encrypted storage is an open owner question. The staff record follows the same rule since 2026-12-10 (BR-298).
5. **Emergency contact** for a login account is ONE number: no name, relationship, alternate number or address.
6. The account, the admin profile, the details, the role assignment and ONE create audit row are one transaction; if any write fails nothing is kept. The audit image is unchanged (role, zone/warehouse, admin code) and `changedFields` names the details provided (e.g. `email`, `altMobile`), never a value.
7. Reads: the create responses echo the details as stored; `GET /admin/accounts/{id}` returns them (gated as before: `admin.staff.list_view` or `role.definition.view`); list rows gain no field (`GET /admin/accounts` keeps only the `email` it already had; `GET /admin/sub-warehouse-admins` has none).
8. **What the email is for today.** It is stored, shown in the admin detail and list, and searchable by the list `q`. Sign-in (`POST /auth/login`) and password reset (`POST /auth/forgot-password`, SMS OTP) remain by mobile only; OAuth sign-in never matches a user by email (BR-39). Making it a real login identifier is an owner decision (Open contradictions #40).

**Failure mode if unenforced.** The login form's inputs are silently dropped; two live accounts share an email; an ID number is stored and later leaks; the details appear in a list or an audit row; a failed write leaves a half-created admin.

**Test contract.** (`apps/api/src/modules/admin-accounts/admin-accounts.login-details.test.ts`)
- `BR-297a` Both create bodies accept every detail and ID type, trim, lower-case the email, normalise the ID number and accept `null`; blank, malformed, over-long values, unknown ID types, `idProofName`, a client-sent `idProofNumberLast4` and other unknown keys are rejected; responses and the detail carry the five fields (`idProofNumberLast4`).
- `BR-297b` Alt mobile equal to the mobile, an ID number without its type, or an ID number of the wrong shape for its type is 422 on the field before any write, never echoing the number; a type alone is accepted (both paths, mocked repo).
- `BR-297h` The ID number rules per type: normalising, and valid and invalid shapes for each type.
- `BR-297c` The email unique violation is 409 `ADMIN_EMAIL_TAKEN` on `body.email` without echoing it; a taken mobile stays `CONFLICT`; other errors are not relabelled (both paths).
- `BR-297d` The details are saved inside the create transaction with the ID number as its last 4 only (the full number is not in the repo call, the SQL, the audit row or the response), echoed, and audited by name only; nothing is saved when none is sent (both paths).
- `BR-297e` PostgreSQL: both paths store the email lower-cased and the rest on `admin_profiles` (last 4 only; no column of the account holds the full number); the detail read returns them; an email held by another live user in another case is 409 and leaves nothing; a soft-deleted holder does not block it.
- `BR-297f` The database rejects malformed phones, an unknown ID type, a last 4 that is not 4 upper-case letters or digits, and a last 4 without its type; there is no `id_proof_name` column.
- `BR-297g` Through the real router: 201 with every detail and last 4 only, detail GET the same, list row unchanged, a bad PAN (not echoed), `idProofName` and equal alt mobile 422, taken email 409 `problem+json` on both create paths.

### BR-298 — Warehouse staff ID proof number: collected in full, LAST 4 kept

| | |
|---|---|
| **Source** | Owner/user request 2026-12-10: Create account form, 'No application access' mode. The staff record (BR-295) collects the ID proof NUMBER as the admin login account already does (BR-297), replacing BR-295 item 2 ("no ID number is accepted") |
| **Status** | DERIVED — awaiting owner sign-off (last-4-only storage, as BR-297; full or encrypted storage is the open question of *Open contradictions* #40) |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-staff/` (`POST /admin/warehouse-staff`, `PATCH /admin/warehouse-staff/{id}`, `GET /admin/warehouse-staff/{id}`), reusing the BR-297 helpers of `apps/api/src/modules/admin-accounts/admin-login-details.ts`; `db/migrations/0249_warehouse_staff_id_proof_number.sql` |
| **Scope** | Track 1 |

**Rule.**
1. `POST /admin/warehouse-staff` and `PATCH /admin/warehouse-staff/{id}` accept `idProofNumber` (string or `null`, optional): the full number as typed, at most 40 characters, normalised (spaces and hyphens removed, upper case) to letters and digits only. It is the same field as BR-297. A client-sent `idProofNumberLast4` is an unknown key (422).
2. **Create.** A number without `idProofType` is 422 on `body.idProofType`; a number of the wrong shape for its type is 422 on `body.idProofNumber` (the BR-297 item 4 patterns: AADHAAR, PAN, DRIVING_LICENSE, VOTER_ID, PASSPORT; format only). No message echoes the number. Both checks run before any write.
3. **Only the last 4 characters go past the service.** They are stored in `warehouse_staff.id_proof_number_last4` (CHECK `^[A-Z0-9]{4}$`, and a last 4 needs a type); the full number never reaches the repo, the SQL, a log, an audit row or a response.
4. **PATCH.** The type a number is checked against is the body's `idProofType` when present, else the stored one (no type anywhere, or a body that clears the type while sending a number: 422 on `body.idProofType`). `idProofNumber: null` clears the last 4. A `PATCH` that changes or clears `idProofType` without sending a number clears the stored last 4 (a last 4 of another kind of document is meaningless). Sending the same number again is a no-op (no write, no audit row).
5. **Audit.** The create audit row's `changedFields` adds `idProofNumber` when one was given; a `PATCH` that changes the last 4 lists `idProofNumber`. Field names only, never a value.
6. **Reads.** The detail read and the `POST` / `PATCH` results carry `idProofNumberLast4` (string or null). List rows gain nothing. Permissions are BR-83's, unchanged.
7. The older BR-167 sub-resource (`/admin/warehouse-staff/{id}/documents`, table `warehouse_staff_documents`), which stores a typed document number, is not changed by this rule.

**Failure mode if unenforced.** A full government ID number is stored and later leaks; a last 4 survives a change of ID type and is shown against the wrong document; the number appears in an audit row or an error message.

**Test contract.** (`apps/api/src/modules/warehouse-staff/warehouse-staff.test.ts`)
- `BR-298a` Create and `PATCH` bodies accept `idProofNumber` (normalised) or `null`; over-long, non-alphanumeric, empty and non-string values and a client-sent `idProofNumberLast4` are rejected.
- `BR-298b` Create: a number without a type is 422 on `body.idProofType`, a wrong shape 422 on `body.idProofNumber`, before any write, never echoing the number (mocked repo).
- `BR-298c` Create: the repo receives the last 4 only; the full number is in no query, audit row or response; the audit row names `idProofNumber` (mocked repo).
- `BR-298d` `PATCH`: body type else stored type; no type 422; last 4 only; `null` clears; a type change or clear without a number clears the last 4; a replay writes nothing (mocked repo).
- `BR-298e` The detail response carries `idProofNumberLast4` and no `idProofNumber`; the list row has neither.
- `BR-295k` (real router, PostgreSQL) covers the wrong-shape 422 on `body.idProofNumber` without echoing it.

### BR-299 — Warehouse staff photo and documents are uploaded files, checked, sanitised and kept private

| | |
|---|---|
| **Source** | Owner/user request 2026-12-10: Create account form, 'No application access' mode. The staff record carries a photo and the staff member's documents, picked in the same form. Follows BR-259 (farmer profile photo: own upload, purpose, EXIF/GPS stripped, signed URL) and BR-105 (warehouse documents: upload id in the body, one file backs one record) |
| **Status** | DERIVED — awaiting owner sign-off (document types, create-only documents, who may read them) |
| **Layer** | Server-side, `apps/api/src/modules/warehouse-staff/` (`POST /admin/warehouse-staff`, `PATCH /admin/warehouse-staff/{id}`, `GET /admin/warehouse-staff/{id}`) and `apps/api/src/modules/uploads/` (purposes `STAFF_PHOTO`, `STAFF_DOCUMENT`); `db/migrations/0250_warehouse_staff_photo_and_attachments.sql` |
| **Scope** | Track 1 |

**Rule.**
1. **Upload purposes.** `POST /uploads/sign` accepts `STAFF_PHOTO` and `STAFF_DOCUMENT`. Both are always recorded PRIVATE (never public), against the signing user. Signing needs `upload.signed_url.create`, which the admin roles already hold.
2. **Create body.** `POST /admin/warehouse-staff` accepts `photoUploadId` (uuid or `null`, optional) and `documents` (optional array of at most 8 strict items `{ docType, uploadId }`; `docType` one of `ID_PROOF`, `ADDRESS_PROOF`, `BANK_PROOF`, `APPOINTMENT_LETTER`, `EMPLOYMENT_AGREEMENT`, `EDUCATION`, `EXPERIENCE`, `OTHER`). Each document type at most once (422 on `body.documents.<i>.docType`) and each upload at most once (422 on `body.documents.<i>.uploadId`). The cap of 8 is the number of document types, not a business threshold.
3. **Every upload is checked before anything is written.** It must exist and not be deleted, have been signed by the acting user (`uploaded_by` = actor), have been signed for `STAFF_PHOTO` (the photo) or `STAFF_DOCUMENT` (a document), read from the storage key prefix, and its bytes must have arrived. The photo must sniff (magic bytes, never the declared type) as a JPEG, PNG or WebP image; a document may be such an image or a PDF; anything else is refused. An image is re-encoded with EXIF and GPS stripped and written back under the same key (BR-16); a PDF is kept as is. Every failure is 422 `VALIDATION_FAILED` on `body.photoUploadId` or `body.documents.<i>.uploadId`, before the transaction opens.
4. **One file, one record.** `warehouse_staff.photo_key` is unique and `warehouse_staff_attachments.upload_id` is unique. An upload already attached to another staff record is 409 `CONFLICT` on `body.photoUploadId` or `body.documents.<i>.uploadId` (the unique violation is translated; the transaction rolls back). One row per (staff member, document type).
5. **One transaction.** The staff row (with `photo_key`), the attachments (with the SNIFFED MIME type), the bank account, the emergency contact and ONE `staff.create` audit row are written together. The audit row's `changedFields` adds `photo` and/or `documents`: names only, never a storage key or an upload id.
6. **PATCH** accepts `photoUploadId`: an upload sets or replaces the photo (checked as in item 3), `null` removes it, omitted leaves it; the same photo again is a no-op. The audit row names `photo`. **Documents are create-only in this version**: `PATCH` has no `documents` field (422) and there is no route to replace or remove an attachment yet.
7. **Reads.** The detail read and the `POST` / `PATCH` results carry `photoUrl` (a 15-minute signed read URL, or null) and `documents`: `[{ id, docType, mimeType, fileUrl, createdAt }]`, oldest first (then by document type), each `fileUrl` signed for 15 minutes. A storage key is never answered. List rows gain nothing. Permissions are BR-83's, unchanged: writes `admin.staff.manage`, reads `admin.staff.list_view`.
8. The older BR-167 sub-resource (`/admin/warehouse-staff/{id}/documents`, a client-supplied `fileUrl`) is not changed by this rule.
9. **Client (admin mobile Staff Detail).** A document opens in the shared in-app document viewer (images and PDFs in the app), never by handing its URL to another app. Each Preview tap re-reads the detail for a fresh signed URL, because the one loaded with the screen expires after 15 minutes. A failed read or a document that is gone shows a message under that document; tapping Preview again retries.

**Failure mode if unenforced.** A staff photo carries GPS or camera EXIF; a public URL to a staff member's ID document; one admin attaches another user's upload, or an arbitrary file disguised as an image; a file backs two people's records; a failed attachment leaves a half-created staff member; a storage key or upload id leaks into an audit row.

**Test contract.** (`apps/api/src/modules/uploads/uploads.test.ts`, `apps/api/src/modules/warehouse-staff/warehouse-staff.test.ts`)
- `BR-299a` `STAFF_PHOTO` and `STAFF_DOCUMENT` are signable, recorded private against the signer, and their key prefix reads back as the purpose.
- `BR-299b` Create body: `photoUploadId` uuid or `null`; up to 8 documents; a repeated doc type or upload, a 9th item, an unknown doc type, a non-uuid, extra keys and `null` rejected; `PATCH` takes `photoUploadId` and no `documents`.
- `BR-299c` A photo upload that is unknown, another user's, a system upload, of another purpose, not uploaded, a PDF or undecodable is 422 on `body.photoUploadId` with nothing written (mocked repo).
- `BR-299d` A valid photo is sanitised, its key reaches the repo, the response carries a 15-minute signed `photoUrl` and no key, the audit row says `photo` without key or id.
- `BR-299e` A document that is unknown, another user's, a `STAFF_PHOTO`, not uploaded or neither image nor PDF is 422 on `body.documents.<i>.uploadId` with nothing written.
- `BR-299f` Documents are attached with their sniffed type (image sanitised, PDF kept), listed with signed 15-minute URLs and no key; the audit row says `photo`, `documents` with no key or upload id.
- `BR-299g` An upload already attached elsewhere is 409 `CONFLICT` on `body.documents.<i>.uploadId` / `body.photoUploadId`.
- `BR-299h` `PATCH` `photoUploadId` sets or replaces (validated), `null` removes, omitted leaves, the same photo is a no-op; audit names `photo` only.
- `BR-299` (client, `apps/mobile/src/roles/admin/tests/staff_record_uploads.test.ts`) A document opens with a fresh signed URL from a new detail read; a gone or unloadable document resolves to "no document"; a failed read rejects; Staff Detail uses the in-app viewer, not `Linking`.

### BR-296 — Market open/close is one effective state shared by checkout, the admin card and the farmer dashboard card; schedules are IST wall-clock, compared in UTC

| | |
|---|---|
| **Source** | Owner request 2026-12-08 (Super Admin "Market Control" card must close/open and schedule the market; the customer home must show "market closed" / the upcoming close or reopening). Documents the previously unlisted per-warehouse market toggle + schedules referenced in code as BR-237 / BR-243 / BR-244 (`apps/api/src/modules/warehouses/market-control.ts`, migration 0207) |
| **Status** | DERIVED — awaiting owner sign-off (customer endpoint, effective-state precedence, all-warehouses mapping of the Super Admin card, past one-time schedules refused). **Amended 2026-12-08** (owner request: "I don't want [the market card] for the customer application — change this to the farmer application"): the status card moved from the customer Home to the farmer dashboard; new farmer read `GET /farmers/me/market-status` with new spec-gap code `farmer.market_status.view_own` (FARMER `own`, every other role `none`) and the zone-warehouse resolution in item 4a — awaiting owner sign-off |
| **Layer** | Server: `apps/api/src/modules/warehouses/market-state.ts` (`resolveMarketState`, pure), `market-control.ts` (`isWarehouseMarketOpen`, `GET /market/status`, admin status/schedule routes, `executeDueMarketSchedules` job), `cart.repo.ts` / `orders.repo.ts` gates. Mobile: admin `MarketControlCard` + `ScheduleMarketOpenCloseScreen` (`roles/admin/api/marketControlModel.ts`), farmer `MarketStatusCard` on the dashboard (`roles/farmer/screens/dashboard/marketStatusCard.ts`, `useMarketStatus.ts`, `MarketStatusCard.tsx`; API `roles/farmer/api/market.ts`). The customer Home card was removed by the 2026-12-08 amendment |
| **Scope** | Track 1 |

**Rule.**
1. A warehouse's market is open or closed by its **effective state**: the most recent of (a) the last status change (`warehouses.market_status_updated_at`, set by an admin's `POST /admin/warehouses/{id}/market-status` or by the schedule job) and (b) the latest occurrence, at or before now, of an active schedule — counted only if it is after both (a) and the moment that schedule was last saved. OPEN and CLOSE at the same instant resolve to CLOSE. With no such occurrence, the stored flag decides.
2. One function computes it. `POST /cart/items` and `POST /orders` (409 `CONFLICT`, `meta.reason = MARKET_CLOSED`), the admin status read, `GET /warehouses/{id}/market-status` and the customer `GET /market/status` all use it, so a due schedule takes effect at its instant even if the schedule job is late or not running. The job only persists the effective state (audit row as the system actor, `actor_id` null) and retires passed one-off schedules; it is idempotent.
3. Schedules are entered as an IST (Asia/Kolkata, fixed +05:30) wall-clock date + time and compared as UTC instants. ONE_TIME and CUSTOM fire once on `scheduleDate`; DAILY every day from it; WEEKLY on its weekday; MONTHLY on its day of month (months without that day are skipped). A ONE_TIME/CUSTOM schedule whose instant is not in the future is 422 `VALIDATION_FAILED`.
4. `GET /market/status` (`catalog.browse`; 401 without a token, 403 for FARMER) returns only `isOpen`, `nextChangeAt` (UTC ISO), `nextChangeAction` and a reason-free `messageKey` — never the admin's reason, a warehouse id, an actor or farm data (BR-16). Warehouse: the `warehouseId` query if given; else the customer's ACTIVE/LOCKED cart warehouse; else the preferred warehouse; else all active warehouses, closed only if every one is closed. No customer screen calls it since the 2026-12-08 amendment; it is kept for customer-side use and its contract is unchanged.
4a. **(Amendment 2026-12-08)** `GET /farmers/me/market-status` (`farmer.market_status.view_own`; 401 without a token, 403 for CUSTOMER and admin roles) returns the same four allow-listed fields. Warehouse: the `warehouseId` query if given (404 if unknown); else the warehouse of the farmer's zone (`farmers.zone_id -> zones.warehouse_id`, zone not deleted, warehouse live and active); else all active warehouses, closed only if every one is closed. A separate farmer route + code, not a widened `catalog.browse` (which would let a farmer browse the customer catalog) and not a role branch inside `GET /market/status` (an account holding FARMER + CUSTOMER would get whichever role ranks higher).
5. The Super Admin dashboard card is one control over **all active warehouses**: Close (with a reason) / Open applies to each, a schedule is created on each, identical schedules are listed once. **(Amended 2026-12-08)** The farmer dashboard (not the customer Home) shows a card only when the market is closed ("Market is closed" with a factual note that customers cannot place orders until it reopens, plus "Reopens on <IST date> at <IST time>" if scheduled) or a close is scheduled ("Market closes on … at …"), refetches on mount, app foreground and every 5 minutes, and flips at `nextChangeAt` without waiting for the next poll. Customers are still refused at the cart and checkout while closed (item 2); only the Home card was removed.

**Failure mode if unenforced.** The customer is told the market closes at 18:00 yet can still check out at 18:00:40 (or for hours if the job is down); the admin card shows "open" while checkout refuses; a schedule saved for an already-passed time silently closes the market; an admin's internal closure note reaches customers.

**Test contract.** `apps/api/src/modules/warehouses/market-state.test.ts` (`BR-296a`..`BR-296j`), `apps/api/src/modules/warehouses/market-status.farmer.test.ts` (`BR-296` HTTP, amendment: 401, CUSTOMER 403, FARMER 200 with only the four keys, the farmer's zone warehouse closed -> closed while another warehouse's closure does not affect it, no-zone fallback closed only when every warehouse is closed, explicit `warehouseId` wins / unknown 404 / malformed 422), `apps/api/src/rbac/rbac.test.ts` (`farmer.market_status.view_own` rows), `apps/api/src/modules/warehouses/market-status.customer.test.ts` (`BR-296` HTTP: 401/403, allow-listed keys with no reason/warehouse id, scheduled reopening as `nextChangeAt`, past one-off refused 422, due schedule closes card and cart gate before the job runs, job persists once, warehouse resolution); `apps/api/src/modules/warehouses/market-control.test.ts` (BR-243 admin toggle/schedules/audit). App side `apps/mobile/src/roles/admin/tests/market_control_model.test.ts`, `apps/mobile/src/roles/farmer/tests/br-296.market_status_card.test.ts` (moved from the customer role by the 2026-12-08 amendment).
- `BR-296a` Flag alone decides when no schedule is due; no next change without schedules.
- `BR-296b`/`c` A scheduled close is reported as `nextChangeAt`, and the market is closed from that instant.
- `BR-296d` A scheduled reopening after a close is reported, then takes effect at its instant.
- `BR-296e` IST day boundary: 00:15 IST on 9 Dec is 18:45 UTC on 8 Dec.
- `BR-296f` A manual change after an occurrence overrides it; `BR-296g` a recurring schedule saved after today's occurrence is not retroactive.
- `BR-296h` Inactive schedules ignored; WEEKLY/MONTHLY recurrence; `BR-296i` same-instant tie closes; `BR-296j` all-warehouses combination.

### BR-300 — Super Admin edits role grants in-app; the database overrides docs/rbac.json, within a privilege ceiling

| | |
|---|---|
| **Source** | Owner decision 2026-12-10: role grants are editable from the Super Admin "Assign access" screen, and **the database overrides the file** (`docs/rbac.json` stays the default and the spec of what ships). Matrix §10 `Edit role permissions` (`role.permission.edit`, SA only) |
| **Status** | DERIVED — **awaiting owner sign-off** (locked roles, the privilege ceiling items 4a–4e, PATCH body semantics, `RBAC_OVERRIDE_TTL_MS` default of 5 s, fail-closed 503) |
| **Layer** | Server-side: `apps/api/src/rbac/grantPolicy.ts` (policy), `apps/api/src/rbac/grantOverrides.ts` (runtime overlay + cache), `apps/api/src/rbac/requirePermission.ts`, `apps/api/src/modules/roles/` (`PUT /roles/{code}/permissions`, `DELETE /roles/{code}/permissions/overrides`, `GET /roles[/{code}]`), `apps/api/src/server.ts`; `db/migrations/0251_role_permission_overrides.sql`; `db/seed/002_permissions.js`; `scripts/check-rbac-drift.ts` |
| **Scope** | Track 1 (API; the mobile screen follows) |

**Rule.**
1. **Effective grant.** For every (permission, role) the server enforces the valid in-app override stored in `role_permissions` (`is_override = true`) when there is one, else the `docs/rbac.json` grant. Every `requirePermission` / `resolveScope` decision and the `/auth/me` permission list use the effective grant. (The BR-37 in-service backstop in `inventory.service.ts` deliberately still reads the file: an override cannot let a Sub Warehouse Admin approve stock adjustments.)
2. **Who.** `PUT /roles/{code}/permissions` and `DELETE /roles/{code}/permissions/overrides` need `role.permission.edit` (SUPER_ADMIN only); every other role is 403 before any SQL.
3. **Locked roles** (409 `ROLE_LOCKED`, nothing read or written): every role that holds `role.permission.edit` by default (SUPER_ADMIN: no lockout, and `role.permission.edit` can never be removed from it), and the end-user roles whose scope dimension is `farmer_id` / `customer_id` (FARMER, CUSTOMER: BR-16 farm-anonymity and the BR-36 own-data rules are not loosened from an admin UI). Editable: TOHFA_ADMIN, FARMER_ADMIN, MAIN_WH_ADMIN, SUB_WH_ADMIN. All derived from `docs/rbac.json`, no role named in code.
4. **Privilege ceiling** (422 `ROLE_GRANT_NOT_ALLOWED`, `errors` on `body.grants.<i>.scope`, `meta.violations`; nothing written). For an editable role, `none` (removing a grant) and the role's own `docs/rbac.json` value are always allowed; any other value is refused when:
   - a. `SUPER_ADMIN_ONLY` — every role other than the editors holds the permission at `none` in `docs/rbac.json` (the "SA only" rows: fair price ceiling, payouts above Rs 10,000, allocation, admin creation, role editing, system config, raw DB export, …). Such a permission is never granted to another role, at any scope.
   - b. `PREDICATE_MUST_STAY` — the default is `conditional`: only `conditional` (with the permission's predicate) or `none` (e.g. a Farmer Admin can never get `all` on `listing.approve`, which would drop BR-29 NOT_OWN_LISTING).
   - c. `CONDITIONAL_NOT_DEFAULT` — `conditional` is never introduced where the default is not `conditional` (predicates live in `docs/rbac.json`).
   - d. `SCOPE_NOT_IN_USE` — `own` / `view` only where `docs/rbac.json` already grants that permission at that level to some role (a handler written for `all` callers may not narrow its query for `own` / `view`).
   - e. `DIMENSION_ESCAPE` — a warehouse- or zone-confined role (SUB_WH_ADMIN, FARMER_ADMIN) is not raised to `all` where its default is not `all` (`all` skips the BR-30 warehouse filter).
5. **Codes.** Unknown role: 404. Unknown permission: 422 `VALIDATION_FAILED` on `body.grants.<i>.permissionCode`. Scope must be one of `all`, `own`, `view`, `conditional`, `none`; each permission at most once; at least one entry; no extra keys (422).
6. **Body.** PATCH semantics: listed permissions are set, others unchanged. A grant set to its `docs/rbac.json` value is stored unmarked (no longer an override).
7. **One transaction, serialized, audited, idempotent.** The role row is locked (`FOR UPDATE`), the changed grants are written (with `override_by`, `override_at`), `rbac_override_version` is bumped and ONE `audit_log` row (`role.permission.edit`, entity `role`, actor, before/after of the changed grants) is written with the same client; a failure rolls all of it back. Saving what is already stored writes nothing, bumps nothing and audits nothing. **Reset** (`DELETE …/overrides`) restores every override of the role to its default the same way (`role.permission.reset` audit row); no overrides = no-op.
8. **Reads.** `GET /roles[/{code}]` add per grant `isOverride` and `defaultScope`, per role `editable` and `overrides` (removals included, with `updatedBy` / `updatedAt`).
9. **Cache.** Each API process keeps the overrides in memory. After a committed save the process reloads at once, so its very next request uses the new grants. Other processes re-check `rbac_override_version` at most every `RBAC_OVERRIDE_TTL_MS` (default 5 000 ms, 0 = every request) and reload when it moved, so a change reaches every instance within that window. There is no cross-instance push (no Redis pub/sub in the app): **a removed grant can still be honoured by another instance for up to the TTL** (documented limitation).
10. **Fail closed.** The server does not start when the overrides cannot be loaded; a due version check that fails refuses the request with 503 `AUTHORIZATION_UNAVAILABLE` (never falls back to `docs/rbac.json`, which would restore removed grants); in production a process that never loaded them refuses every permission check. A stored override that breaks items 3–4 (hand-edited, or made illegal by a later `docs/rbac.json` change) is ignored at runtime and logged; the file default applies.
11. **Seed and drift check.** `db/seed/002_permissions.js` never overwrites a marked override and reports it in `--check` without counting it; it still repairs unmarked drift. `pnpm rbac:check` reports a marked, policy-compliant override as intended (exit 0), fails an override that breaks items 3–4 (re-implemented independently in the script), and still fails any unmarked mismatch.

**Failure mode if unenforced.** A Super Admin removes their own `role.permission.edit` and nobody can edit grants again; an admin UI quietly hands a Farmer Admin the fair price ceiling, `all` on approving their own listing, or a Sub Warehouse Admin every warehouse; a removed grant keeps working because the server reads only the file, or comes back when the cache cannot be refreshed; a seed run silently undoes the owner's change; a grant change with no audit trail.

**Test contract.** `apps/api/src/rbac/grantOverrides.test.ts`, `apps/api/src/modules/roles/roles.permissions.test.ts`, `apps/api/src/rbac/grantOverrides.scripts.db.test.ts`.
- `BR-300a` Locked roles derived from rbac.json; 409 `ROLE_LOCKED`; `role.permission.edit` cannot be removed from SUPER_ADMIN.
- `BR-300b` Unknown role 404, unknown permission 422; body validation (scope enum, duplicates, empty, extra keys).
- `BR-300c`–`f` Ceiling items 4a–4e, table-driven over rbac.json; `BR-300g` the default is always legal.
- `BR-300h` Overlay: static mode = rbac.json; valid overrides apply, invalid ones are ignored.
- `BR-300i` Version check after the TTL, reload only on change; immediate reload after a save.
- `BR-300j` Fail closed: 503 when unverifiable; enabling fails when the first load fails.
- `BR-300k` The next request after a save uses the new grants (403 -> 200 on grant, 200 -> 403 on removal), unit and PostgreSQL.
- `BR-300l` One transaction: writes, version bump and one audit row with the same client, rolled back together; cache refreshed only after commit; refresh failure does not fail the save.
- `BR-300m` Idempotent replay writes and audits nothing; a value equal to the default clears the override.
- `BR-300n` Reset restores defaults, audited once; second reset is a no-op.
- `BR-300o` Only SUPER_ADMIN reaches the write routes (401 / 403 for every other role).
- `BR-300p` Two edits of one role are serialized by the row lock.
- `BR-300q` A seed re-run keeps a marked override and repairs unmarked drift.
- `BR-300r` `rbac:check` passes with a marked legal override, fails an unmarked mismatch and an illegal override.

### BR-301 — New Crop suggests the expected harvest date from the crop's own days to harvest; a perennial crop gets no exact date

| | |
|---|---|
| **Source** | Owner decision 2026-12-14 ("proceed"): stop setting every crop's expected harvest to planted + 75 days (`DEFAULT_MATURITY_DAYS`, e.g. a planned Avocado showed "Harvest in 69d"); use each crop's own days to harvest from the Crop Master; do not promise an exact date for a perennial (tree) crop. Closes the BR-290 open item about New Crop |
| **Status** | DERIVED |
| **Layer** | Mobile only: `apps/mobile/src/roles/farmer/screens/farm/crops/newCrop/` (`harvestSuggestion.ts`, `useNewCropForm.ts`, `DatesGradeStep.tsx`, `constants.ts`) and `NewCropScreen.tsx`. No server, spec or permission change: `expectedHarvestOn` is already optional in `createFarmCropBody` / `FarmCropCreateRequest` |
| **Scope** | Track 1 (Farmer app) |

**Rule.**
1. **Suggestion = planting date + the crop's days to harvest.** The crop master's `durationDays` is read only with BR-290's `parseDurationDays` (item 3). One value ("70 days") adds that many calendar days; a range ("90 - 120 days") adds the minimum, as BR-290 D4's estimated harvest does.
2. **No fixed default.** A missing or unparsable `durationDays` gives no suggestion: the expected harvest date is left empty with a short hint that days to harvest are not set, and the farmer may pick a date. There is no fallback number of days for any crop.
3. **Perennial crops.** When the crop master marks the crop `isPerennial` (BR-290 item 1), no date is suggested even if it has a duration; the field is left empty with a short hint, and the farmer may pick a date.
4. **The farmer's own date wins.** The suggestion follows the crop and the planting date (re-derived when either changes) only until the farmer picks an expected harvest date by hand; after that, changing the planting date or the crop never overwrites it.
5. **Saving.** An empty expected harvest date is not sent (`expectedHarvestOn` omitted); a set one is sent as `YYYY-MM-DD`. Planned vs growing is unchanged (a new crop is still created `PLANNED`).

**Failure mode if unenforced.** Every crop, from 45-day greens to a fruit tree, gets the same 75-day harvest date; dashboard and calendar countdowns ("Harvest in 69d") and harvest planning are wrong from the day the crop is added; a perennial planting promises a first picking that will not come for years; a date the farmer chose is silently replaced when they adjust the planting date.

**Test contract.** (`apps/mobile/src/roles/farmer/tests/new_crop_harvest_suggestion.test.tsx`)
- `BR-301` Beans (`70 days`) planted 2026-12-14 suggests 2027-02-22; a range crop uses the minimum; missing or unparsable durations give no suggestion (never 75); a perennial gives none, with the hint; a hand-picked date survives a later planting-date and crop change; an empty date opens the calendar at the planting date and is left out of the request; `DEFAULT_MATURITY_DAYS` / `addMaturityDays` no longer exist; the hint strings have Tamil translations.

### BR-302 — A farmer edits their own profile; the email changes only by a code sent to the new address; the alternate mobile is an Indian +91 number different from the primary

| | |
|---|---|
| **Source** | Owner request 2026-12-14 (farmer profile edit, built by the owner; server review fixes "yes fix the server email issue too"): the farmer edits name, date of birth, gender, alternate mobile, email, farming type, experience, address, language and photo from the app; the email must not be settable without proving it |
| **Status** | DERIVED |
| **Layer** | API: `apps/api/src/modules/farmer-applications/` (`PATCH /farmers/me`, `POST /farmers/me/email/otp`, `POST /farmers/me/email/verify`; `farmer.profile.edit_own`); `db/migrations/0252_farmer_alt_mobile.sql`, `0253_farmer_email_verification.sql`, `0254_farmer_verified_email.sql`; `EMAIL_OTP_EXPOSE_DEV_CODE` in `apps/api/src/config.ts`. Mobile: the farmer profile screens (adapted separately) |
| **Scope** | Track 1 (Farmer app) |

**Rule.**
1. **One save, all or nothing.** A profile edit writes the `users` row (name, language, email removal) and the `farmers` row in ONE transaction with a `farmer.profile.edit_own` `audit_log` row (before/after of the farmer-editable fields, `changedFields`). A failure in any statement applies nothing. Mobile and Aadhaar stay locked (BR-33).
2. **The email changes only by code.** `PATCH /farmers/me` accepts `email` only as `null` (remove the email and its verified mark) or the farmer's current address in any case (a no-op). Any other address is 422 `VALIDATION_FAILED` on `body.email`. `POST /farmers/me/email/otp {email}` sends a code to the NEW address and keeps the pending address only on the code row (`farmer_email_verifications.email`); the farmer's email is untouched. `POST /farmers/me/email/verify {email, code}` then writes `users.email` AND the verified mark in ONE transaction with a `farmer.profile.email_verified` audit row. An address another live account holds is 409 `CONFLICT` at code request (the same exposure as the customer flow, `/customers/me/email/otp`) and is re-checked inside the verify transaction (409, and the unique index `uq_users_email_live` is the final word on a race).
3. **"Verified" belongs to an address.** `farmers.verified_email` records the lower-cased address that was proved. `emailVerified` is `lower(users.email) = verified_email`, so any change of `users.email` by any path (including the admin `PATCH /admin/farmers/{id}`) makes it false without anyone clearing a flag.
4. **The code.** Length `system_config.otp_length`, expiry `system_config.email_otp_ttl_minutes`, lock after `system_config.otp_max_attempts` wrong codes (429 `OTP_LOCKED`; wrong codes are 422 `OTP_INVALID` with `meta.remainingAttempts`; expired 422 `OTP_EXPIRED`). Only SHA-256 of the code is stored. A code is checked against the address it was sent to and is single use: a successful verify spends every outstanding code of that farmer. Resend cooldown `OTP_RESEND_SECONDS` (429 `OTP_RESEND_TOO_SOON`) and at most `EMAIL_OTP_MAX_SENDS_PER_HOUR` sends per hour (429 `RATE_LIMITED`), both with `meta.retryAfterSeconds`; the check and the insert run under a per-farmer advisory lock so concurrent requests cannot both pass. No transport configured is 503 `EMAIL_NOT_CONFIGURED` with nothing spent. The code is returned in the response (`_mockCode`) ONLY when the server runs with `EMAIL_OTP_EXPOSE_DEV_CODE=true` (default off; boot fails if it is set in production).
5. **Date of birth.** A real calendar date (YYYY-MM-DD; `2000-02-30` is refused) not after today in Asia/Kolkata; else 422 `VALIDATION_FAILED`. `null` clears it.
6. **Alternate mobile.** Optional; Indian E.164 `+91` followed by 10 digits starting 6-9; must differ from the primary mobile (422); not OTP-verified; not unique across accounts; `null` clears it.
7. **Strict body.** An unknown key in `PATCH /farmers/me` is 422 (`FarmerProfileUpdate` has `additionalProperties: false`).

**Failure mode if unenforced.** A failed save leaves the old address marked verified on a new one (shown as "verified" though never proved); a farmer types someone else's address and owns it in `users.email` (blocking the real owner, and the 409 tells them which addresses exist); a code sent to one address verifies another; two parallel requests bypass the resend cap; any non-production server hands out the code to whoever asks.

**Test contract.** (`apps/api/src/modules/farmer-applications/farmer-profile-edit.test.ts`, `farmer-email-verification.test.ts`, `farmer-profile-email.db.test.ts`)
- `BR-302a` profile fields read and saved; a failure in the second statement (bad date reaching Postgres) leaves `users.email`, the name and the verified mark unchanged (real SQL).
- `BR-302b` PATCH with a different email is 422 on `body.email` and writes nothing; `null` removes and un-verifies; the current address is a no-op; a code request for a new address does not touch the email; verify writes email + mark once; 409 for an address held by another account at request and at verify.
- `BR-302c` `emailVerified` follows the address: a direct `users.email` change and an admin edit make it false; a case-only difference keeps it true.
- `BR-302d` alternate mobile format and must differ from the primary.
- `BR-302e` impossible or future `dob` is 422 (schema and HTTP).
- `BR-302f` stored hash equals sha256(code); wrong address refused and not counted; single use (also an older outstanding code); attempts lock; expiry; cooldown and hourly cap; four concurrent requests send one code; `_mockCode` only with the flag; the flag defaults off and is refused in production.
- `BR-302g` the `farmer.profile.edit_own` and `farmer.profile.email_verified` audit rows are written in the same transaction.
- `BR-302h` unknown PATCH key refused; the BR-33 locked keys still reach the 403.

**Open owner items.** (1) Alternate mobile: Indian-only format, no OTP check and no uniqueness are the implemented defaults, not confirmed by the owner. (2) Locked fields: `docs/openapi.yaml` says sending mobile/Aadhaar on `PATCH /farmers/me` is 422 `INVALID_STATE_TRANSITION`, the code answers 403 `FIELD_LOCKED`; behaviour left unchanged pending a decision. (3) The 409 at code request reveals that an address is in use (accepted because the customer flow already does it).

### BR-314 — A quality check carries up to five photos: the inspecting admin's own QC_PHOTO uploads, served only as signed URLs

| | |
|---|---|
| **Source** | Derived rule (admin Receiving wizard "Quality Check Photos", added 2026-12-14). Extends BR-118, BR-119, BR-263, BR-204 |
| **Status** | DERIVED |
| **Layer** | API: `apps/api/src/modules/goods-receipts/` (`POST /admin/goods-receipts/{id}/quality-check` `photoUploadIds`, `GET /admin/goods-receipts/{id}`), `apps/api/src/modules/uploads/uploads.schema.ts` (`QC_PHOTO` sign gate), reusing `crops/cropImage.ts` `resolveImageUpload` and the signer. Mobile: `apps/mobile/src/roles/admin/screens/warehouse/receiving-qc/qcPhotoUpload.ts` |
| **Scope** | Track 1 (Admin app) |

**Rule.**
1. **Attach by upload id.** `QualityCheckCreate.photoUploadIds` takes 0-5 upload ids. Each must be an upload the caller signed, with purpose `QC_PHOTO`, of an image type, whose bytes are in storage and really are a JPEG/PNG/WebP; EXIF/XMP/IPTC still in it are stripped and written back before it is attached (the same checks as a crop image, BR-263). Anything else, or the same id twice, is 422 `VALIDATION_FAILED` on `body.photoUploadIds` and nothing is written. The storage keys are stored on `quality_checks.photo_keys`, in the order given.
2. **Never a caller-chosen key.** The old request field `photos` (free strings, stored as-is) must be empty: a stored key is now signed for reading, so accepting any string would let a caller read any object in storage. A non-empty `photos` is 422.
3. **Served as signed URLs.** The quality-check response and `GET /admin/goods-receipts/{id}` `qualityCheck.photos` carry 15-minute signed read URLs, never keys. A replay (BR-118) answers fresh URLs from the stored keys and attaches nothing again.
4. **Who may sign.** `POST /uploads/sign` with purpose `QC_PHOTO` additionally needs `inventory.quality_check.perform` (403 otherwise) and accepts images only. The upload is private.

**Failure mode if unenforced.** Any string reaches `photo_keys` and is later signed: an admin could plant another purpose's key (a farmer document, a staff ID) on a check and read it back; a photo with dock GPS in its EXIF is served as-is; a farmer or customer could fill storage with QC_PHOTO uploads.

**Test contract.** `apps/api/src/modules/goods-receipts/goods-receipts.qc-photos.test.ts` (`BR-314a`..`BR-314g`); mobile `apps/mobile/src/roles/admin/tests/qc_photo_upload.test.ts` (`BR-314`: the body sends only finished uploads, at most five).

**Open owner items.** (1) The per-item `QualityCheckItemCreate.photoKeys` is still a free-string array stored as-is and returned as-is (no UI sends it); it should get the same treatment before anything uses it. (2) `GoodsReceiptCreate.photos` (GRN photos) likewise stores free strings and returns them raw. (3) No orphan sweep removes a QC photo that was uploaded but never attached.

---

### BR-315 — A UPI / card / net-banking checkout creates a PENDING_PAYMENT order with a gateway order for the server total

| | |
|---|---|
| **Source** | Owner decision 2026-12-15 (all payment methods wanted). Amends BR-17; reuses BR-200 (one pricing path), BR-22 (cart hold), BR-251 (invoice), BR-16, BR-20 |
| **Status** | DERIVED |
| **Layer** | API: `apps/api/src/modules/orders/orders.service.ts` (`checkout` → `placeGatewayOrder`), `orders.payment.service.ts`, `orders.payment.repo.ts`, `orders.repo.ts` (`createOrder` `pending`), `src/payments/` (gateway provider: `mock` / `razorpay`). Migration `0263_order_gateway_payments.sql`. Mobile client: `apps/mobile/src/roles/customer/api/orderPayment.ts` (cites this rule as "BR-220") |
| **Scope** | Track 1 (Customer app) |

**Rule.**
1. `POST /orders` with `paymentMethod` `UPI`, `CARD` or `NETBANKING` (Idempotency-Key required) prices the cart through the same path as WALLET and the quote (BR-200), opens a gateway order (Razorpay Orders API) for **exactly the server total in integer paise**, receipt = the order number, and stores the order `PENDING_PAYMENT` / `paymentStatus PENDING` with one `payments` row (`ref_type ORDER`).
2. The response is the `Order` plus a `payment` block: `gateway RAZORPAY`, `gatewayOrderId`, `razorpayKeyId` (the PUBLIC key id; the secret never leaves the API), `amount` (= `totalAmount`), `currency INR`, `expiresAt`. The block is present only while the order is `PENDING_PAYMENT`. The client never sends an amount.
3. **Stock hold.** The cart's allocation reservation (`allocations.reserved_qty`, BR-22) becomes the order's hold: the cart is converted, the reservation is NOT released, and nothing is written to the stock ledger. `shelfAvailability` already counts every reservation as a claim, so the held stock cannot be sold twice. No wallet row, no SALE ledger row, no invoice and no `order.confirmed` event exist until the payment is confirmed (BR-316).
4. **Replay.** The same Idempotency-Key returns the same order and the same `gatewayOrderId`, and opens no second gateway order (the key is stored on the order, unique per customer; a concurrent duplicate gets the winner's order).
5. **Unavailable.** When the gateway has no configured key id / secret, when the gateway refuses or does not answer, or when `system_config.checkout.gateway_payment_window_minutes` is missing or not a positive whole number, checkout is 503 `PAYMENT_GATEWAY_UNAVAILABLE` and nothing is written (the app shows its "online payment unavailable" path). Under `PAYMENT_PROVIDER=mock` the gateway order id and key id are synthetic, but the signature scheme is the real HMAC (mock secret), so the same verify code runs.
6. The order response is the same allow-list serializer as every customer order: no farm identity (BR-16), no handover OTP or its hash (BR-20).

**Failure mode if unenforced.** An amount chosen by the client is charged; a retried request opens a second gateway order or a second order; the held stock is sold to someone else while the customer pays; an unpaid order looks like a purchase.

**Test contract.** `apps/api/src/modules/orders/orders.gateway-payment.test.ts` (`BR-315: …`, unit, fakes) and `orders.gateway-payment.db.test.ts` (`BR-315 / BR-316 (DB)`, PostgreSQL, needs migration 0263).

---

### BR-316 — Only a verified, captured payment confirms a gateway order, through ONE confirm function shared by verify and the webhook

| | |
|---|---|
| **Source** | Owner decision 2026-12-15 (all payment methods wanted). Extends BR-251, BR-163, BR-36 |
| **Status** | DERIVED |
| **Layer** | API: `orders.payment.service.ts` (`verify`, `confirmCapture`, `handleWebhookEvent`), `POST /orders/{id}/payment/verify` (`orders.routes.ts`), `POST /webhooks/razorpay` (`topup.service.ts` hands non-top-up events to the order payment service), `src/payments/checkoutSignature.ts`. Mobile client cites this rule as "BR-221" |
| **Scope** | Track 1 (Customer app) |

**Rule.**
1. `POST /orders/{id}/payment/verify` takes the Razorpay handler response (`razorpayOrderId`, `razorpayPaymentId`, `razorpaySignature`). The signature must equal HMAC-SHA256(`<gatewayOrderId>|<paymentId>`, key secret) for **this order's** gateway order; otherwise 422 `PAYMENT_SIGNATURE_INVALID` and nothing changes.
2. Under the `razorpay` provider the server then reads the payment from Razorpay: a different gateway order is 422 `PAYMENT_SIGNATURE_INVALID`; an amount other than the server total is 409 `PAYMENT_AMOUNT_MISMATCH`; a payment only `authorized` (or Razorpay unreachable) is **202** `{code: PAYMENT_PENDING, orderId}` — not an Order, the app polls `GET /orders/{id}`.
3. A captured payment for the right amount runs `confirmCapture`, which locks the order row and, only while it is `PENDING_PAYMENT`: converts the held reservation into SALE stock-ledger rows exactly as wallet checkout does, sets `CONFIRMED` / `PAID`, marks the `payments` row `CAPTURED` with the gateway payment id, writes `order_status_history`, issues the BR-251 invoice (payment reference: none from the wallet) and an `audit_log` row in the same transaction, and publishes `order.confirmed` after commit. A second verify, or a webhook for the same capture, changes nothing (200 with the Order / `duplicate: true`).
4. The `payment.captured` webhook (signature checked with `RAZORPAY_WEBHOOK_SECRET`, as for top-ups) calls the same `confirmCapture`, so a payment the app never verified still confirms the order.
5. A capture for an order that is already `CANCELLED` (expired or cancelled, BR-317) never re-confirms it: `paymentStatus` becomes `REFUND_DUE` (a person refunds it) and verify answers 409 `ORDER_PAYMENT_EXPIRED`. If the held stock is gone when the capture arrives (the SALE row is refused), the order is cancelled, its hold released, and the payment marked `REFUND_DUE` the same way.
6. Another customer's order is 404 (never 403, BR-36). A WALLET order has nothing to verify: 409 `ORDER_NOT_AWAITING_PAYMENT`.

**Failure mode if unenforced.** A forged or replayed client callback confirms an unpaid order; verify and the webhook each convert stock and issue an invoice (double sale); a late capture silently resurrects a cancelled order or is silently kept.

**Test contract.** `orders.gateway-payment.test.ts` (`BR-316: …`), `orders.gateway-payment.db.test.ts`, `apps/api/src/modules/topup/topup.order-webhook.test.ts` (`BR-316: …` webhook routing).

---

### BR-317 — An unpaid gateway order is cancelled by the customer or expires after a configured window, releasing its hold and slot

| | |
|---|---|
| **Source** | Owner decision 2026-12-15 (all payment methods wanted). Extends BR-247 (customer cancel), BR-22 (hold release) |
| **Status** | DERIVED |
| **Layer** | API: `orders.service.ts` (`cancelOwnOrder`), `orders.payment.service.ts` (`cancelPendingInTx`, `expireUnpaidOrders`), job `order-payment-expiry-sweep` (`src/jobs/queue.ts`, `worker.ts`). Config `system_config.checkout.gateway_payment_window_minutes` (migration 0263, seeded 15). Mobile client cites this rule as "BR-222" |
| **Scope** | Track 1 (Customer app) |

**Rule.**
1. `payment.expiresAt` = order time + `checkout.gateway_payment_window_minutes` (system_config, never a literal), stored on the order (`payment_expires_at`).
2. `POST /orders/{id}/cancel` on the caller's own UPI/CARD/NETBANKING order while `PENDING_PAYMENT`: `CANCELLED`, the held reservation goes back to its allocations exactly once, a booked delivery slot is released, history + `audit_log` in the same transaction, `order.cancelled` after commit; the response is the full `Order`. No money moves and no stock-ledger row is written (none was).
3. For a UPI/CARD/NETBANKING order in any other status the cancel is 409 `ORDER_NOT_AWAITING_PAYMENT`: a paid gateway order is not cancelled through the wallet-refund path of BR-247 (its money is at the gateway). WALLET orders keep BR-247 unchanged.
4. The `order-payment-expiry-sweep` job (every minute) cancels each ONLINE order still `PENDING_PAYMENT` past `payment_expires_at`, the same way (actor `JOB`, action `order.payment.expire`). It re-checks under the row lock and is idempotent: a second run expires nothing.
5. A capture that arrives for an order still `PENDING_PAYMENT` but past `expiresAt` and not yet swept is confirmed (its hold was never released). After expiry/cancel it becomes `REFUND_DUE` (BR-316.5).

**Failure mode if unenforced.** An abandoned payment holds stock and a slot forever; a double cancel releases the hold twice (phantom stock); a paid UPI order is cancelled with no refund.

**Test contract.** `orders.gateway-payment.test.ts` (`BR-317: …`), `orders.gateway-payment.db.test.ts` (`BR-317 (DB)`).

**Open owner items.** (1) Refunds of `REFUND_DUE` order payments are manual (no automatic gateway refund for orders yet). (2) A customer cannot self-cancel a CONFIRMED order paid by UPI/card/net banking (needs a gateway refund flow). (3) Admin cancel (`POST /admin/orders/{id}/cancel`) and warehouse reassignment of a `PENDING_PAYMENT` online order do not release or move the hold (`fulfilment.service.ts` was not changed); only the customer cancel and the expiry sweep release it. Until that is decided, staff should let such an order expire rather than cancel or reassign it.

---

### BR-318 — CASH is not a customer checkout method

| | |
|---|---|
| **Source** | Owner decision 2026-12-15 (all payment methods wanted, cash excluded for online orders). Supersedes the Track-1 501 for CASH (BR-15/BR-17) |
| **Status** | DERIVED |
| **Layer** | API: `orders.service.ts` `assertPaymentMethod` (checkout and quote). Mobile client cites this rule as "BR-223" |
| **Scope** | Track 1 (Customer app) |

**Rule.** `POST /orders` and `POST /orders/quote` with `paymentMethod: CASH` are 422 `PAYMENT_METHOD_DISABLED`, checked before anything is read or written. (Counter sales keep their own CASH rules, BR-94.)

**Failure mode if unenforced.** A cash-on-delivery order is confirmed with nothing paid, contradicting BR-17.

**Test contract.** `orders.gateway-payment.test.ts` (`BR-318: …`), `orders.test.ts` (`BR-318: rejects CASH payment method with 422 PAYMENT_METHOD_DISABLED`, formerly the BR-15 501 test).

---

### BR-319 — Only a server-CONFIRMED order is shown to the customer as a successful purchase

| | |
|---|---|
| **Source** | Owner decision 2026-12-15 (all payment methods wanted) |
| **Status** | DERIVED |
| **Layer** | API: order status is only ever set `CONFIRMED` for a gateway order by `confirmCapture` (BR-316); `GET /orders/{id}` exposes `status`, `paymentStatus` and the `payment` block. Client: `apps/mobile/src/roles/customer/api/orderPayment.ts` `outcomeForOrder`, `CheckoutScreen` (cites this rule as "BR-224") |
| **Scope** | Track 1 (Customer app) |

**Rule.** The app shows success only for an order whose server `status` is `CONFIRMED`; an SDK "success" alone is never success. Server side: a gateway order stays `PENDING_PAYMENT` (with its `payment` block) until a verified capture; verify answers 202 `PAYMENT_PENDING` while the payment is only authorized; pending/unpaid orders are not purchases (customer purchase stats and catalog "bought" signals already exclude `PENDING_PAYMENT`).

**Failure mode if unenforced.** A customer is told an order is placed when the payment failed, or an unpaid order is packed.

**Test contract.** `orders.gateway-payment.test.ts` (`BR-319: …`, `BR-316 / BR-319: … authorized -> pending`).

### BR-320 — The order stock check counts what checkout already set aside for the order, plus the free shelf; the dashboard counts CONFIRMED orders that are short

| | |
|---|---|
| **Source** | Owner decision 2026-12-15 (the stock check reported shortages that were not real, and the admin app showed `—` because no rule was agreed). Supersedes the per-line maths of BR-156; extends BR-163 and BR-100 |
| **Status** | DERIVED (the rule is the owner's decision of 2026-12-15; two details are UNCONFIRMED implementer defaults, see *Not covered*) |
| **Layer** | API: `GET /admin/orders/{id}/stock-check` and the `stockShortageOrders` field of `GET /admin/orders/summary` (`fulfilmentService.checkStock` / `getOrdersSummary`), both reading ONE shared statement (`apps/api/src/modules/orders/stockCheck.repo.ts` `stockCheckFiguresSql`) and ONE rule function (`stockCheck.rule.ts` `evaluateOrderStock` / `countShortOrders`). Client: `apps/mobile/src/roles/admin/screens/warehouse/orders/StockCheckScreen.tsx` and the Orders dashboard "Stock Shortage" card |
| **Scope** | Track 1 (Admin app, Main and Sub Warehouse) |

**Rule.**
1. **Why the old maths was wrong.** At checkout the order's stock already leaves the shelf: `convertAllocationsAndAppendStockLedger` (and the DIRECT/MARKET confirm) writes `SALE` rows (`ref_type` `ORDER`, `ref_id` the order) and the ledger trigger lowers `qty_available`. BR-156 then compared the ordered quantity with that already-reduced shelf, so a fully stocked order could read as short (a batch the order emptied read 0).
2. **Per line**, at the order's warehouse, for the line's crop and grade, in integer grams:
   - `orderedKg` = the line's `qty_kg`;
   - `setAsideKg` = what was already taken for THIS order: the absolute sum of its `SALE` rows on batches of that crop and grade at that warehouse, net of the `RETURN_IN` rows a cancellation (`ref_type` `ORDER_CANCEL`, the order) or a refunded return (`ref_type` `return_request`, a return of the order) put back (BR-249); never below zero. The ledger is read only (BR-37);
   - `freeShelfKg` = what is on the shelf now and claimed by nothing else: the BR-100 effective shelf (`shelfFreeSql`: `qty_available` less cart holds and pending DIRECT/MARKET sale lines) summed over the `ACTIVE` batches of that crop and grade at that warehouse;
   - `coveredKg` = min(`orderedKg`, `setAsideKg` + `freeShelfKg`); `shortageKg` = `orderedKg` − `coveredKg` (≥ 0);
   - line `status` = `SHORTAGE` when `shortageKg` > 0, else `IN_STOCK`; order `status` = `INSUFFICIENT` when any line is short, else `AVAILABLE`.
3. **Several lines of one crop and grade** (a DIRECT sale split across batches) share one set-aside and one free shelf, handed out in line order (set-aside first, then free shelf), because checkout does not record which line a `SALE` row is for. The group is short exactly when its total ordered quantity exceeds set-aside + free shelf.
4. **Response fields** (names kept so existing consumers do not break): `orderedKg`; `reservedKg` = the set-aside counted for the line; `availableStockKg` = `freeShelfKg` of the line's crop and grade; `availableKg` = `coveredKg`; `shortageKg`; `status`. Every quantity is a kg string with three decimals.
5. **Any status answers.** A check on a `PACKED` or later (`PACKED`, `READY_FOR_PICKUP`, `DISPATCHED`, `OUT_FOR_DELIVERY`, `DELIVERED`, `PICKED_UP`, `RETURNED`), `CANCELLED` or `PENDING_PAYMENT` order is answered (not 404), but only a `CONFIRMED` order (still to be packed) can be short in a way that matters.
6. **Dashboard count.** `GET /admin/orders/summary` returns `stockShortageOrders`: the number of `CONFIRMED` orders inside the same scope and the same `warehouseId` / `from` / `to` filters as its other counts that have at least one `SHORTAGE` line, computed from the same statement and the same rule function as the single-order check (one query for all orders, no per-order call), so the two can never disagree.
7. **Scope and privacy.** Permission `order.list.view_all` for both; an order outside the caller's warehouse scope is 404 like an unknown id, and a summary `warehouseId` outside it answers zeros, never 403 (BR-30). Read-only, no audit row. No batch, farmer or farm field is read or returned (BR-16).
8. **Bounded queries.** The check is two statements whatever the number of lines (the order, then the figures); the summary count is one statement whatever the number of orders.

**Not covered — UNCONFIRMED implementer defaults.**
- A `PENDING_PAYMENT` order's own hold (a cart reservation for a gateway order, or its pending DIRECT/MARKET sale lines) is a claim inside BR-100's free shelf and is not part of its set-aside, so such an order can read short against its own hold. It is never counted on the dashboard.
- The line-order hand-out of item 3.
- **Reassigned orders.** Only stock set aside at the order's CURRENT warehouse counts. An order reassigned after checkout (`POST /admin/orders/{id}/assign-warehouse`, BR-27) keeps its `SALE` rows at the original warehouse, so at the new warehouse it reads short unless that warehouse's free shelf covers it. This follows the owner's wording ("from that warehouse's batches"); the dev data of 2026-12-15 has two such orders (placed at Kotagiri, reassigned to Ooty, already past packing). Whether a reassignment should move the set-aside is an owner question.

**Failure mode if unenforced.** Warehouse staff see shortages for orders whose stock is already set aside (and the dashboard inflates the count), chase stock that is not missing or hold up packing; or, read the other way, an order without its stock is packed as if covered.

**Test contract.** `apps/api/src/modules/orders/fulfilment.stockcheck.test.ts` (unit: `BR-320: …` covered by set-aside; free shelf fills the gap; real shortage; cancelled/restocked netting; exact grams; same crop+grade lines; summary counts only CONFIRMED orders with a shortage; out-of-scope order 404 and out-of-scope summary filter 0), `apps/api/src/modules/orders/fulfilment.stockcheck.db.test.ts` (PostgreSQL, rolled back: the shared SQL on a real ledger, ORDER_CANCEL netting, summary agrees with the single-order check), `apps/mobile/src/roles/admin/tests/orders_stock_check.test.ts` (mappers and wiring).

---

### BR-321 — A farmer delivery received short of what the purchase order still expects records the shortfall and a reason, moves the order to PARTIALLY_RECEIVED, tells the farmer, and can be closed short

| | |
|---|---|
| **Source** | Owner request 2026-12-15 ("yes, draft and implement": the Quantity Verification step showed Expected / Received / Difference / Shortage and nothing was saved, explained, reflected on the purchase order or told to the farmer). Wording and behaviour follow the transfer receipt precedent (BR-102 item 5: a short line records the variance and needs a note; BR-126), which is NOT changed. Interacts with BR-106 (stocking), BR-10 (quality counter-offer), BR-30, BR-35, BR-118 |
| **Status** | DERIVED (the rule is the owner's request; every default listed under *Not covered* is an UNCONFIRMED implementer default) |
| **Layer** | API: `POST /admin/goods-receipts` (`goodsReceiptsService.createGoodsReceipt`, `receiptShortfallGrams`; repo `findReceiptIntake`, `setPurchaseOrderStatus`), the receipt reads (`GET /admin/goods-receipts`, `/{id}`, the receipts nested in `GET /admin/purchase-orders/{id}`), `POST /admin/purchase-orders/{id}/close-short` (`purchaseOrdersService.closeShort`, permission `purchase.order.close_short`); `db/migrations/0264_goods_receipt_shortfall.sql`; event `goods.receipt.short` -> template `GOODS_RECEIPT_SHORT`. Client: the admin Goods Receiving wizard (Quantity Verification / Quantity detail), Receiving History detail, Shipment detail "Close as short" |
| **Scope** | Track 1 (Admin app, Main and Sub Warehouse; farmer in-app notification) |

**Rule.**
1. **Expected vs received.** For a new goods receipt, `expectedKg` = the purchase order's `quantity_kg` minus the `gross_qty_kg` of ALL its earlier receipts (whatever their quality-check outcome: the same "received so far" the admin app's "Received X of Y" sums), never below 0. `shortfallKg` = max(0, `expectedKg` - `grossQtyKg`). Computed by the SERVER in integer grams from the stored order and receipts, with the purchase order row locked (`FOR UPDATE`) so two receipts of one order are measured one after the other. Never taken from the client.
2. **Reason.** A receipt with `shortfallKg` > 0 requires `shortfallReason` in `TRANSIT_LOSS`, `WEIGHING_DIFFERENCE`, `PARTIAL_HARVEST`, `FARMER_NOT_DELIVERED_BALANCE`, `OTHER`; when `OTHER`, a non-empty `shortfallNote` (trimmed, at most 500 characters; optional for the other reasons). Missing reason: 422 `VALIDATION_FAILED` on `body.shortfallReason`; `OTHER` without a note: 422 on `body.shortfallNote`; nothing is written (no receipt, purchase-order change, audit row, idempotency claim or notification). A receipt that is NOT short **ignores** a reason or note it was sent (all three columns NULL), because the app compares with the ordered quantity and may ask for a reason on a later receipt the server finds is not short (see *Not covered*).
3. **Persisted and read back.** `goods_receipts.shortfall_qty_kg`, `shortfall_reason`, `shortfall_note` (nullable; a quantity always with its reason; `OTHER` always with a note: CHECK constraints). Returned as `shortfallQtyKg` / `shortfallReason` / `shortfallNote` on the create response, the list rows, the detail and the receipts nested in the purchase-order detail. Receipts recorded before 0264 keep NULL: nothing is computed retroactively.
4. **Purchase order.** After the receipt, an `ISSUED` or `PARTIALLY_RECEIVED` order becomes `RECEIVED` when the gross received in total covers `quantity_kg`, else `PARTIALLY_RECEIVED` (existing `po_status` values; no enum value is added). A `RECEIVED` or `CANCELLED` order keeps its status. The receipt's audit row carries `purchaseOrderStatus: { before, after }`.
5. **Close short.** `POST /admin/purchase-orders/{id}/close-short` (`purchase.order.close_short`) with `{ reason, note? }` (same reason set; note required for `OTHER`) moves a `PARTIALLY_RECEIVED` order to `RECEIVED` and stores `short_closed_at`, `short_closed_by`, `short_close_reason`, `short_close_note`, with one `purchase.order.close_short` audit row in the same transaction (BR-35). Any other status: 409 `INVALID_STATE_TRANSITION`, nothing written. Another warehouse's order is the same 404 as an unknown one (BR-30). A closed-short order is no longer an incoming shipment and a new receipt on it is 409 `INVALID_STATE_TRANSITION`.
6. **Farmer notification.** After commit, best-effort (the BR-163 pattern), never failing the receipt: the farmer of the order gets `goods.receipt.short` (template `GOODS_RECEIPT_SHORT`: GRN number, produce name, shortfall kg, reason CODE). Never the admin's note, never another farmer's data. A replay (BR-118) notifies nobody again.
7. **Money and stock unchanged.** Nothing here touches payouts (price x `accepted_qty_kg`), the stock ledger or BR-106 stocking.

**Not covered — UNCONFIRMED implementer defaults.**
- The reason set, the 500-character note bound, and the farmer seeing the reason as its code (no translated label in the notification).
- "Received so far" counts every earlier receipt's gross, including one the quality check rejected (matches the app's existing figure); a re-delivery to replace rejected goods is therefore not expected by the order.
- A reason sent on a receipt that is not short is ignored rather than refused (422), because the wizard's "expected" is the ordered quantity, not the outstanding one.
- A receipt that covers the order moves it to `RECEIVED` (the first code path that moves a purchase order past `ISSUED`); an extra delivery on a `RECEIVED` order (not closed short) is still recorded, as before. Whether a `CANCELLED` order may take a receipt is not re-decided here.
- Permission `purchase.order.close_short` grants mirror `purchase.order.view` (SUPER, TOHFA, MAIN `all`; SUB `own`); a Main admin with assigned warehouses is confined to them.
- Close short has no Idempotency-Key (no money moves; a repeat is the 409) and does not notify the farmer.

**Failure mode if unenforced.** A short farmer delivery leaves no record of how much was missing or why, the purchase order still looks fully open, the farmer never learns the warehouse received less, and an order whose balance will never come sits in the incoming queue forever; or a client-side figure decides the shortfall.

**Test contract.** `apps/api/src/modules/goods-receipts/goods-receipts.shortfall.test.ts` (unit, `BR-321: …`: server-computed shortfall from the outstanding quantity including a second receipt on the same order, exact grams, missing reason 422, OTHER needs a note, reason ignored when not short, closed-short order 409, audit carries the purchase-order move, notification after commit with the code and never the note, notification failure does not fail the receipt), `apps/api/src/modules/purchase-orders/purchase-orders.close-short.test.ts` (unit: close moves to RECEIVED with an audit row, 409 from any other status, out-of-scope 404, audit failure rolls back, body rules), `apps/api/src/rbac/rbac.test.ts` (grant rows), `apps/mobile/src/roles/admin/tests/receiving_shortfall.test.ts` (mappers and wiring). The SQL runs only against a database with 0264 applied (the existing DATABASE_URL-gated goods-receipt suites exercise it).

### BR-322 — Home shows one rail per category that has products, after the curated rails

| | |
|---|---|
| **Source** | Owner request 2026-12-16 (the customer Home should show every category as its own row of products, as in the Figma home design) |
| **Status** | DERIVED (the rule is the owner's request; the rail size and ordering are UNCONFIRMED implementer defaults) |
| **Layer** | API: `GET /catalog/home` (`CatalogService.getCatalogHome`, `categoryRails`) |
| **Scope** | Track 1 (customer app Home) |

**Rule.**
1. After the admin-curated rails (BR-152), `sections` carries one rail per active category that has at least one sellable product, in the category order the catalog already returns. The rail's `id` is the category id, its `title` the category name, its `subtitle` null.
2. A category a curated rail already targets (a BR-152 `CATEGORY` rail) is not repeated.
3. Items are the category's products through the BR-16 serializer, filtered by the caller's warehouse like the other catalog reads, name order, at most 10 per rail (a layout size, UNCONFIRMED). A category with no products gets no rail.

**Failure mode if unenforced.** A customer sees only "For You" and the few curated rails and has to open Categories to find anything else; or a curated category shows twice.

**Test contract.** `apps/api/src/modules/catalog/catalog.test.ts` (`BR-322: …`: a rail per category with products and none for an empty one, titles/ids, at most 10 items, no farm identity; a curated category is not repeated).

---

### BR-323 — A business customer's GST & business record is "Recorded" only when every required item is present; a GSTIN is format-checked and recorded, never marked verified

| | |
|---|---|
| **Source** | Owner design 2026-12-16 (Figma frames "GST & Business" list and "M12-574a Edit GST & Business Details") |
| **Status** | DERIVED (the Recorded/Incomplete split and the field list are the owner's design; the defaults marked UNCONFIRMED below are implementer choices) |
| **Layer** | API: `GET /admin/customers` (items, `summary.businessIncomplete`, `segment`, `gstRecord`), `GET /admin/customers/{customerId}`, `PATCH /admin/customers/{customerId}`; pure function `gstRecord()` in `apps/api/src/modules/customers/gstRecord.ts` (mirrored in SQL by `GST_INCOMPLETE_SQL` in `customers.repo.ts` for the summary count and the filter). Mobile: Super Admin Customers Management, "GST & Business" list and "GST & Business Details" page. |
| **Scope** | Track 1 (admin app) |

**Rule.**
1. The record applies to business customers only (`customerType` B2B or HORECA). A RETAIL customer has no GST record: `gstRecordStatus` is `null` and `missingRequired` is `[]`, and it never appears on the GST & Business list (`segment=BUSINESS`).
2. A business customer's record is `RECORDED` only when ALL of these are present: the legal/business name (`businessName`, non-blank), the business type (`businessType`, non-blank), a format-valid GSTIN (`^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$`, the same pattern as the `customers_gstin_format_chk` constraint and the app's `isValidGstin`) and a billing address with line 1, city, state and a 6-digit pincode. Otherwise it is `INCOMPLETE`.
3. `missingRequired` lists exactly the missing items, as codes in this fixed order: `BUSINESS_NAME`, `BUSINESS_TYPE`, `GSTIN` (absent or not format-valid), `BILLING_ADDRESS`. It is `[]` exactly when the record is `RECORDED`. The app turns the codes into display text; the API never sends display text.
4. ONE pure function computes status and missing items for the list items and the detail. The list `summary.business` (existing) and `summary.businessIncomplete` count the whole visible set (BR-91e), not the page or the filters; the `gstRecord` list filter and the count use an SQL predicate that mirrors the function item for item.
5. GST is recorded, not verified: this release integrates no GST verification service. The GST & Business page shows a fixed "Not verified (no verification service is integrated)" and "Verification reference or date: Not supported", and has no verified toggle. `customers.gst_verified` and the `gstVerified` request/response field are KEPT for compatibility (other clients and the existing BR-160 PATCH contract); the app never sends `gstVerified`, and `gstVerified` plays no part in the Recorded/Incomplete status.
6. New editable fields on `PATCH /admin/customers/{customerId}` (`customer.profile.edit`): `contactPerson`, `businessPhone` (`^\+?[0-9]{10,15}$`, the BR-180 contact-phone pattern), `businessEmail` (an e-mail, at most 254 characters), `businessAddress` (a `CustomerAddressInput`, or `null` to clear). `gstin`, `gstVerified`, `registeredBusinessName` and `gstRegisteredAddress` additionally require a non-`view` `customer.gst_details.manage` scope (403 `FORBIDDEN` otherwise, as BR-160e already does for `gstin`). A malformed field is 422 `VALIDATION_FAILED` with `errors["body.<field>"]`.
7. The billing address is stored like the existing create-time `businessAddress`: a `customer_addresses` row (label `OFFICE` when none is given, never the default address), now pointed at by `customers.billing_address_id` (migration 0265). Replacing it inserts a new row and soft-deletes the previous billing row only when it is not the default address and no order uses it as a delivery address (an order's address is never rewritten).
8. The audit row (`customer.profile.edit`, same transaction) lists the changed field NAMES in `after.changedFields`; it never carries the values of the contact person, business phone, business e-mail or any address (personal data), and nothing logs them.
9. Masking (BR-92): for an `own` (masked) actor `businessPhone`, `businessEmail` and `businessAddress` are ABSENT; the status is still computed from the full record.
10. `invoicesIssued` (detail only) counts the customer's invoices with status `ISSUED` or `CREDIT_NOTED` that are not credit notes. `updatedAt` is `customers.updated_at`, or `createdAt` when the row was never updated.

**UNCONFIRMED defaults (owner to confirm).** (a) Contact person, business phone, business e-mail, registered business name and GST registered address are optional (not part of "Recorded"). (b) "Invoices issued" excludes DRAFT, CANCELLED and credit notes. (c) Existing business customers get no billing address backfilled: they show "No billing address recorded" until an admin records one. (d) Country is shown as India and is not stored (`customer_addresses` has no country column). (e) Registered business name and GST registered address are GST fields (need `customer.gst_details.manage`). (f) The dashboard `detailsPending` count (BR-160 era, which still counts an unverified GSTIN as pending) is NOT changed by this rule.

**Failure mode if unenforced.** An admin believes a B2B buyer's GST record is complete when the GSTIN or billing address is missing and invoices go out without them; or the app shows a "verified" GSTIN that nobody verified.

**Test contract.** `apps/api/src/modules/customers/customers.gst-business.test.ts` (`BR-323: …`: every missing combination and GSTIN format; RETAIL has no record; list items and detail carry the status; summary count passed through; PATCH accepts and rejects the new fields with 422 on the field; GST fields need the GST scope; audit image has field names and no values; masked actor; out-of-scope 404). Mobile: `apps/mobile/src/roles/admin/tests/gst_business_logic.test.ts` and `gst_business_wiring.test.ts`.

---

### BR-324 — No invented or default pictures: a product, cart line, order thumbnail or listing crop shows its own admin-uploaded picture or an empty neutral tile

| | |
|---|---|
| **Source** | Owner review of PR #209 on 2026-12-16 ("No fallback for pictures") |
| **Status** | DERIVED (the rule is the owner's review instruction) |
| **Layer** | API: `serializeProduct` / `serializeRestockingProduct` (`catalog.service.ts`, `photos`), order thumbnails (`orders.service.ts`, `thumbnails[].imageUrl`), cart lines (`cart.service.ts`, `items[].imageUrl`). Mobile: farmer Create Listing steps 1 and 2; customer product card, product detail and modals, cart bar, Checkout cart pill, Home category rails, cart, order history and tracking. |
| **Scope** | Track 1 (customer app, farmer listing flow) |

**Rule.**
1. A product's `photos` is its own `photo_url` when it has one, else the crop type's signed admin-uploaded image (BR-263), else `[]`. The API never builds a picture URL that nobody uploaded (for example from the icon key or the crop id).
2. An order thumbnail's `imageUrl` is the crop type's signed image, or `null`. A cart line's `imageUrl` is the crop type's signed image, or `null`.
3. The app renders a picture only from those URLs (and, on the Home category rails, only from the category's own `imageUrl`). With no picture, or a picture that fails to load, it shows an empty neutral tile in the existing placeholder style: never a bundled stock or "matching" photo picked by name, slug or position.
4. The farmer Create Listing steps show the crop type's own image or an empty neutral tile; never a bundled stock crop photo.

**Failure mode if unenforced.** A customer or farmer sees a photo that is not of the product being sold (a stock strawberry on a cart holding carrots), or a broken link to a file nobody uploaded, and trusts it as the real produce.

**Test contract.** `apps/api/src/modules/catalog/catalog.test.ts` (`BR-324: …`: in-stock and restocking products with no photo and no crop image have `photos` `[]`, the restocking product carries only its own signed image, both pass the response schema), `apps/api/src/modules/orders/orders.thumbnails.test.ts` (`BR-324: …`: a thumbnail without a crop image carries `imageUrl: null` and passes the order summary schema), `apps/api/src/modules/cart/cart.image.test.ts` (`BR-324: …`: a cart line without a crop image carries `imageUrl: null`). Mobile: `apps/mobile/src/tests/br-324_no_invented_pictures.test.ts` (source-reading: the listing screens, product card, Home, modals, grid, detail, cart, checkout and order screens reference no stock-photo fallback; the Home rails use only the category's own `imageUrl`; the cart bar has no default fruit pictures; the order thumbnail type allows `null` and is guarded).

---

### BR-325 — The admin invoice detail shows each figure from its real source (the invoice row and the order it names), to admin readers only; a figure with no source stays the dash

| | |
|---|---|
| **Source** | Owner request 2026-12-16 (fill the admin invoice detail's dashes with real data wherever a source exists); extends BR-128 (buyer), BR-36 / BR-30 (visibility unchanged), BR-92 (no mobile), BR-251 (checkout invoice); `docs/rbac.json` `invoice.view_own` (existing code, unchanged) |
| **Status** | DERIVED (the "Generated by" classification below is an implementer reading of the issuing paths, awaiting owner confirmation) |
| **Layer** | API: `invoicesService.getInvoice` (`toInvoiceAdminContext`, gate on the resolved visibility), `invoicesRepo.findAdminContext`, `invoicesRepo.listInvoices` (same-query joins). Mobile: `billing-invoices/mappers.ts` (`toInvoiceDetail`), `InvoiceDetailScreen.tsx`, `screens/finance/InvoicesGstBillingScreen.tsx`. No schema change. |
| **Scope** | Track 1 (admin app: Finance "Create or View Invoice", an order's View Invoice, the warehouse billing area) |

**Rule.**
1. `GET /invoices/{id}` always carries `adminContext`. It is an object only when the caller's `invoice.view_own` grant resolves to an admin visibility (`all`; or a Sub Warehouse Admin's `warehouses`, for an invoice of its own warehouse's order, which is the only kind it can read); for a customer or farmer reading their own invoice it is `null`. The decision is made on the server from the resolved visibility, never by hiding in the app.
2. The block is an explicit allow-list built from the invoice row and the order it names: `createdAt` (`invoices.created_at`), `generatedBy`, `customerCode` (the invoice customer's `customers.customer_code`, or `null`), and `order` (`orders.order_number`, `channel`, `warehouse_id` with `warehouses.name`, `payment_status`, `payment_method`, `discount`, `placed_at`), or `order: null` when the invoice names no order. No farm, farmer or batch field, no mobile, no address and no OTP is read or returned, at any depth.
3. `generatedBy` is `{ source: SYSTEM }` when the invoice was issued on the checkout path (idempotency key `order-invoice:<orderId>`, BR-251), by the buyer's own action (the issuing user is the invoice customer's user, e.g. a cancellation credit note) or with no issuer; a customer's name is never shown as the issuer. It is `{ source: STAFF, staffName }` (the issuing user's `users.full_name`) when the issuing user holds a staff role assignment (any role other than CUSTOMER and FARMER). Otherwise it is `null`.
4. `GET /invoices` rows carry `buyerName` (the BR-128 rule) and `orderNumber` (the named order's number; `null` on a farmer-side invoice), read in the same query as the rows (no per-row read), with the list's visibility unchanged.
5. The admin detail screen shows: Order No. = `adminContext.order.orderNumber` (else the number of the order the screen was opened from when the invoice names that order, else the dash); Sales channel, Warehouse, Payment status and Payment method from `adminContext.order` (else the dash); Bill To = the buyer's name and, when known, "Customer ID: <customer code>", never a mobile (BR-92); each line's unit from `InvoiceDetail.lines[].unit` (the grade stays inside the description, as issued); Discount = the order's discount, the row hidden when the invoice names no order (never an invented 0); the timeline's "Invoice Generated" = `createdAt`, "Invoice Linked to Order" = `order.placedAt`, that step hidden when there is no order; Generated By = "System" (an i18n string) or the staff name, else the dash. The Finance invoice list's title and subtitle show the row's `orderNumber` and `buyerName`, else the dash.

**Failure mode if unenforced.** The admin sees dashes for facts the system holds; or a customer reading their own invoice receives TOHFA-internal fields (warehouse, staff names); or a customer's name is shown as the staff member who generated an invoice; or a mobile reaches the invoice view.

**Test contract.** API (`apps/api/src/modules/invoices/invoice-admin-context.test.ts`, fake repo / fake executor): `BR-325a` every admin visibility gets the block built from the source and it parses with the strict schema; extra source columns (farm, batch, mobile, address, OTP) never reach it at any depth. `BR-325b` a customer and a farmer reading their own invoice get `adminContext: null` and the source is never read. `BR-325c` a Sub admin's warehouse visibility is handed to `findById`; an invoice outside it is 404 and no block is read. `BR-325d` an invoice that names no order has `order: null`. `BR-325e` the "generated by" classification. `BR-325f` the list is one statement and maps `buyerName` / `orderNumber` by allow-list. The DB-backed key-set test `BR-128a` lists `adminContext`. Mobile (`apps/mobile/src/roles/admin/tests/br-325_invoice_admin_detail.test.ts`): the detail mapper fills every figure from the block, hides the discount and linked-to-order rows without an order, never emits a mobile, applies the "Generated by" rule, and the screens are wired to those fields (source-reading checks).

---

### BR-326 — A wallet transfer's history row names the other party, by display name only

| | |
|---|---|
| **Source** | Owner / user request 2026-12-17 (a received transfer showed only "Money Received" and the amount, not who sent it); extends BR-150 (wallet transfers), BR-36 (own-scope ledger), BR-197 (own-ledger display fields) |
| **Status** | DERIVED. Deliberately differs from BR-150g/i, where the transfer lookup and the transfer history show a MASKED name (`maskName`, e.g. "G***") and a masked mobile: by user request the ledger row shows the other party's real display name and no mobile at all. Awaiting owner confirmation. |
| **Layer** | API: `walletRepo.listTransactions` (same-query LEFT JOINs to `wallet_transfers` and both parties' `customers` / `users` rows), `transferCounterparty`, `walletTransactionResponse.counterparty`. Mobile: `api/walletMoney.ts` (`presentTransaction`), `CustomerWalletScreen.tsx` (`TransactionRow`). No schema change. |
| **Scope** | Track 1 (customer app: Wallet, transaction history) |

**Rule.**
1. `GET /wallets/me/transactions` carries `counterparty` on every row. On a row whose `refType` is `WALLET_TRANSFER` it is `{ displayName }`, the other party of that transfer: the sender when the row's wallet is the transfer's recipient wallet (the `TRANSFER_IN` leg), the recipient when the row's wallet is the transfer's sender wallet (the `TRANSFER_OUT` leg). The side is decided by comparing wallet ids, never by the txn type text. On every other row it is `null`; a transfer row whose wallet is neither side, or whose other party has a blank name, is also `null` (no guessed party).
2. `displayName` is the other party's `users.full_name`, trimmed. Nothing else about that person is read or returned: no id (user, customer, wallet), no email, no mobile, masked or not, at any depth.
3. The lookup is in the same statement as the ledger rows (no per-row read), and the list stays the caller's own wallet (BR-36: another customer's rows are never returned). The admin ledger views (`wallet.admin.ts`, `customers.repo.ts`) are unchanged and do not carry the field.
4. The customer app shows, under the row title, "From <name>" on a received transfer and "To <name>" on a sent one (i18n keys `customer.wallet.tx.from` / `customer.wallet.tx.to`, English and Tamil); with `counterparty` null or absent no such line is shown.

**Failure mode if unenforced.** The customer sees "Money Received" with no idea who sent it; or the row leaks the other person's mobile, email or ids; or a guessed party is shown.

**Test contract.** API (`apps/api/src/modules/wallet/wallet.counterparty.test.ts`, fake executor / fake repo): `BR-326a` a received row names the sender; `BR-326b` a sent row names the recipient; `BR-326c` non-transfer rows are `null`; `BR-326d` a row that is neither side, or a blank name, is `null`; `BR-326e` no mobile, email, id key or digit run at any depth, strict schema parse; `BR-326f` one statement, joined by `ref_id`, names from `full_name`, no mobile/email column read; `BR-326g` the service lists only the actor's own wallet. Mobile (`apps/mobile/src/roles/customer/tests/br-326_wallet_transfer_counterparty.test.ts`): the row view model builds the From/To line from `counterparty`, no line when it is null, both catalogues carry the keys with the `{{name}}` placeholder, and the screen renders the line (source-reading check).

### BR-327 — Send Money by mobile or wallet ID, from recent recipients, confirmed by an OTP to the sender's own mobile, with the fee shown from config

| | |
|---|---|
| **Source** | Owner Figma designs 2026-12-17 ("Send Money", "Search person", mobile / wallet-ID filled states, "Confirm Transfer" sheet, "Money Sent Successfully!"); extends BR-150 (wallet transfers), BR-32 (OTP machinery), BR-197 (txnCode), BR-326 (names shown) |
| **Status** | DERIVED. Amends BR-150g: lookup and the create response now return the recipient's FULL name (owner decision relayed 2026-12-17, like UPI apps show the registered name) instead of `maskName`. The `GET /wallets/me/transfers` history keeps the masked name (BR-150i). UNCONFIRMED defaults listed below await the owner. |
| **Layer** | DB: migration `0266_wallet_code_and_transfer_otp.sql`. API: `wallet-transfers.{schema,repo,service,routes}.ts`, `wallet.{repo,schema,service}.ts` (`walletCode`), `auth.schema.ts` / `auth.service.ts` (internal OTP purpose type). Mobile: `roles/customer/api/transfers.ts`, `roles/customer/utils/sendMoney.ts`, `CustomerSendMoneyScreen.tsx`, `CustomerWalletScreen.tsx`, `customer.wallet.{en,ta}.json`. |
| **Scope** | Track 1 (customer app: Wallet, Send Money) |

**Rule.**
1. **Wallet ID.** Every wallet has `wallets.wallet_code`: `TOHFA` + 8 random digits + a Luhn check digit (the column default `app_new_wallet_code()`, so every insert path gets one; existing wallets are backfilled by 0266; UNIQUE, never changed). The owner sees their own code on `GET /wallets/me` (`walletCode`) and on the Wallet screen ("Your wallet ID", copyable). The API rejects a code that fails the pattern or the check digit with 422 before any lookup.
2. **Recipient.** Lookup, OTP request and create take exactly one of mobile / wallet code (both or neither: 422). A wallet code finds only an eligible CUSTOMER wallet (same eligibility as BR-150f/j); unknown is the same 404 as an unknown mobile; the caller's own code is 422 `WALLET_TRANSFER_SELF`. The OTP request shares the lookup rate-limit buckets (BR-150g).
3. **Names.** Lookup, the create response and the recent-recipients list carry `displayName` = `users.full_name`, trimmed. Lookup and create never return another person's full mobile (only `mobileMasked`); the app shows the number the user typed or picked.
4. **Recent recipients.** `GET /wallets/me/transfers/recipients` lists the distinct recipients of the caller's OWN sent transfers, newest first, still eligible, `limit` 1..50 (default 20): `{ displayName, mobile, walletCode }` only; never ids or emails, never anyone who only sent money TO the caller. No customer profile: empty list.
5. **OTP confirmation.** While `system_config.wallet.transfer_otp_required` is not `false` (a missing or non-boolean value means required), `POST /wallets/me/transfers` needs `otp: { challengeId, code }` from `POST /wallets/me/transfers/otp`, which sends a `WALLET_TRANSFER` code to the CALLER's registered mobile through the BR-32 machinery (cooldown, three attempts, expiry, `_mockCode` only under the mock transport) and binds the challenge to sha256(caller, recipient identifier, amount in paise). The create checks: the caller's own challenge of that purpose (otherwise `OTP_INVALID`, identical to an unknown challenge), unused, not locked (`OTP_LOCKED`), not expired (`OTP_EXPIRED`), bound to this recipient identifier and amount (`OTP_INVALID`, checked before the recipient is resolved so a bound OTP cannot probe numbers), then the code (a wrong code is counted outside the transaction; the third locks). The challenge is consumed in the transfer's transaction: single use, and a transfer that fails afterwards leaves it usable. All OTP errors are 422/410/429, never 401, so the app does not treat them as an expired session.
6. **Idempotency.** The Idempotency-Key claim comes first: a replay of the same key and payload returns the first 201 without any OTP; the OTP is not part of the payload fingerprint; another payload is 409.
7. **Fee.** `system_config.wallet_transfer.fee` (money >= 0.00; missing = 0.00; malformed fails closed). `GET /wallets/me/transfers/config` returns `minAmount`, `maxPerTxn`, `fee`, `otpRequired`, `noteMaxLength`; the OTP response returns the server quote `amount`, `fee`, `total`. The sender's `TRANSFER_OUT` row is exactly `total` = amount + fee, the recipient's `TRANSFER_IN` is exactly `amount` (integer paise; the fee stays with TOHFA and is recorded in the audit row; caps count the amount). The create response adds `fee`, `total` and `txnCode` (BR-197 code of the debit row).
8. **App.** "Send Money" is enabled only when the recipient is resolved, the amount is within the server limits and amount + fee is not above the balance. The confirm sheet shows amount, fee and total from the server quote and takes the OTP (hidden by default, eye toggle). The success card shows the real `txnCode`, the IST date and time and `balanceAfter`; closing it refreshes the wallet. The note limit is the server's 100 characters (the mock's "/500" is not used).

**UNCONFIRMED defaults (owner to confirm).** (a) Full names on lookup / create / recipients: anyone holding a customer's mobile or wallet ID can learn their registered name, bounded only by the existing lookup limit (10 per customer, 30 per IP per hour); (b) wallet ID format and that farmer wallets get a code too (only customer wallets are found by it); (c) OTP required by default, every transfer, no amount threshold; (d) fee 0.00, flat (not a percentage), kept by TOHFA; (e) the recent list is people the caller sent to, not received from; (f) note limit stays 100, not the 500 in the mock; (g) the OTP is bound to the identifier as typed, so switching between mobile and wallet ID for the same person needs a new OTP.

**Failure mode if unenforced.** A stolen or shoulder-surfed session moves money without the owner's phone; an OTP sent for Rs 10 to a friend is replayed for Rs 2,000 to a stranger; a mistyped wallet ID pays the wrong person; the fee is hard-coded in the app and disagrees with the debit; the recent list leaks the mobiles of people who paid the caller.

**Test contract.** API `apps/api/src/modules/wallet-transfers/wallet-transfers.br327.test.ts` (fake repos, `BR-327a`..`BR-327x`): Luhn wallet code; exactly-one identifier; lookup by code (full name, masked mobile, no ids); unknown code 404 = unknown mobile; own code refused; OTP required (422 on `body.otp`), sent to the caller's own mobile, single use, wrong code counted and locking, another user's OTP = unknown, bound to recipient and amount (no number probing), expired, not burned by a failed transfer, switch off = no OTP, malformed switch = required, idempotent replay without OTP and 409 on a changed payload, transfer by code with `txnCode`, fee arithmetic in paise (debit total, credit amount, audit), malformed fee fails closed, config endpoint, recipients (own sent only, distinct, newest first, no ids/emails, strict schema), non-customer empty. `apps/api/src/modules/wallet/wallet.wallet-code.test.ts` (`BR-327y`/`z`: `walletCode` on GET /wallets/me, null before 0266). Amended: `wallet-transfers.test.ts` BR-150b/g (full name), `wallet-transfers.e2e.test.ts` (OTP switch off for the BR-150 money cases). Mobile `apps/mobile/src/roles/customer/tests/br-327_send_money_design.test.ts` (pure logic and source-reading wiring).


### BR-328 — Customer support tickets are reviewable from one central inbox, with exactly the BR-91 visibility of the per-customer Support tab

| | |
|---|---|
| **Source** | User request 2026-12-17 ("a ticket a customer raises in the app must be reviewable by admins from one central place, not only by drilling into Customers -> customer -> Support"); extends BR-91 (customer scope), BR-97 (support reads and replies), BR-92 (masking) |
| **Status** | DERIVED. No new permission: reuses `customer.support_history.view` (visibility) and `support.ticket.respond` (reply, BR-97d double gate). Awaiting owner confirmation of the defaults below. |
| **Layer** | API: `customers.{routes,schema,service,repo}.ts` (`GET /admin/customers/support-tickets`, `listAllSupportTickets`, `listAllTickets`). Mobile admin: `api/customers.ts` (`listCustomerSupportInbox`), `screens/warehouse/customers/{supportInbox.ts,CustomerSupportInboxScreen.tsx,CustomersFlow.tsx,CustomersListScreen.tsx,CustomerSupportDetailScreen.tsx,useCustomersData.ts}`, `screens/customers-management/{CustomersManagementFlow,CustomersManagementScreen}.tsx`, `i18n/customerSupportInbox.{en,ta}.json`. No schema change. |
| **Scope** | Track 1 (admin app, Customers area) |

**Rule.**
1. `GET /admin/customers/support-tickets` (`customer.support_history.view`) lists every `support_tickets` row that belongs to a customer (`customer_id` NOT NULL; farmer tickets in the same table and `/admin/support-tickets` are never listed), newest first (`created_at` DESC, id DESC), keyset-paged with the module's opaque cursor (`cursor`, `limit` 1..100, default 20), optionally filtered by `status` in the API vocabulary (`IN_PROGRESS` matches the stored `INVESTIGATING`). The query is strict: a `warehouseId` is 422 (BR-30).
2. Visibility is exactly BR-91, evaluated in SQL per request: scope `all` (SUPER_ADMIN, TOHFA_ADMIN) sees every customer's tickets; scope `own` (MAIN_WH_ADMIN, SUB_WH_ADMIN) sees only tickets of customers with an order or a top-up at the actor's warehouse, or whose `preferred_warehouse_id` equals it (an `own` Main admin with no assigned warehouse sees all, as on every customers route). Soft-deleted customers are excluded. Out-of-scope tickets are absent (an empty page), never 403. FARMER_ADMIN, FARMER and CUSTOMER are 403 at the permission check.
3. Each row is `AdminCustomerSupportTicket` plus `customerId`, `customerName` and `customerCode` (what BR-92 lets a masked actor see), no contact field and no farmer field. For an `own` actor every row is redacted with ITS OWN customer's BR-97 / BR-92a redaction (farmer identity of that customer's orders and the ticket's order, that customer's stored mobile and e-mail), and `messageCount` excludes internal notes BR-97 would drop, exactly as `GET /admin/customers/{customerId}/support-tickets` does.
4. Opening a row uses the existing `GET /admin/customers/{customerId}/support-tickets/{ticketId}`; replying uses the existing double-gated `POST .../replies` (BR-97d), unchanged.
5. App: the central entry ("Support Tickets") is drawn on the customers list of the shared customer flow (Main, Sub and Tohfa hosts) and as a quick action on the Customers Management hub (Super / Tohfa), only when the signed-in admin holds `customer.support_history.view`; it is therefore hidden for Farmer Admin. A row opens the existing ticket detail for that row's customer. The detail now offers a reply box only when the admin holds BOTH `customer.support_history.view` and `support.ticket.respond` and the ticket is not `CLOSED` (BR-97i); a server refusal (422 naming a farmer, 409 closed) is shown under the box. A sent reply refreshes the thread, that customer's ticket list and the inbox. Strings are in English and Tamil.

**UNCONFIRMED defaults (owner to confirm).** (a) Sort is by creation time, not last activity; (b) the inbox has no ticket-summary counts (none exist in the API); (c) the farmer helpdesk screen (`AdminSupportScreen`, farmer tickets) is left unchanged and is not the entry point: it is not reachable from any admin navigation today; (d) the reply composer has no approved design yet (shared card / input / button styles); (e) a CANCELLED ticket (BR-196) still takes a reply, as the server allows (BR-97i refuses only CLOSED).

**Failure mode if unenforced.** A warehouse admin reads tickets of customers never seen at their warehouse; a Farmer Admin reads customer tickets; one customer's farmer or contact data leaks into another row through a merged redaction list; tickets go unanswered because nobody opens every customer.

**Test contract.** API `apps/api/src/modules/customers/customers.support-inbox.test.ts` (stub repo, recording executor, real middleware): `BR-328a` SUPER/TOHFA: repo gets no confinement, nothing redacted; `BR-328b` SUB/MAIN: repo gets `own` access with their warehouse ids; `BR-328c` an unconfinable scope fails closed with an empty page and no read; `BR-328d` per-customer redaction and counts for `own`; `BR-328e` status filter IN_PROGRESS -> INVESTIGATING; `BR-328f` keyset paging; `BR-328g` strict allow-list shape, no farmer or contact key; `BR-328h` the BR-91 predicate is in the SQL for `own`, with a customers join (no farmer tickets) and newest-first order; `BR-328i` no predicate for `all`, FALSE for deny, status and keyset parameterised; `BR-328j` permission matrix (401; 403 FARMER_ADMIN, FARMER, CUSTOMER; 200 four admins) and the path is not captured by `/:customerId`; `BR-328k` the resolved scope reaches the service; `BR-328l` query validation. Amended: `customers.test.ts` route table. Mobile `apps/mobile/src/roles/admin/tests/br-328_customer_support_inbox.test.ts`: the API call (no warehouseId), the row view model, the status filter, both gates, rbac.json and grant tables agree on who gets the entry, source-reading wiring, and the en + ta catalogues.


### BR-329 — A customer support ticket can be assigned to an admin by SUPER_ADMIN or TOHFA_ADMIN only; every reader sees who it is assigned to

| | |
|---|---|
| **Source** | User request 2026-12-17 (assign customer tickets from the central inbox), owner decisions 2026-12-17: only SUPER_ADMIN and TOHFA_ADMIN assign, with the EXISTING `support.ticket.manage_any`; warehouse admins cannot assign but see the assignee; reading stays `customer.support_history.view` (BR-328). Mirrors the farmer help-desk assignment (`PATCH /admin/support-tickets/{id}/assign`, BR-60). |
| **Status** | DERIVED. No new permission code, no rbac.json change, no migration (`support_tickets.assigned_to`, migration 0008, already exists with its index). |
| **Layer** | API: `customers.{routes,schema,service,repo}.ts` (`PATCH /admin/customers/{customerId}/support-tickets/{ticketId}/assign`, `assignSupportTicket`, `updateTicketAssignment`, `userHoldsPermission`; `assignedTo` on every customer ticket shape; `assignee` inbox filter). Mobile admin: `api/customers.ts` (`assignCustomerSupportTicket`, `assignee` param), `screens/warehouse/customers/{supportAssign.ts,CustomerSupportDetailScreen.tsx,CustomerSupportInboxScreen.tsx,CustomersFlow.tsx,useCustomersData.ts,mappers.ts,types.ts}`, `i18n/customerSupportAssign.{en,ta}.json`. |
| **Scope** | Track 1 (admin app, Customers area) |

**Rule.**
1. `PATCH /admin/customers/{customerId}/support-tickets/{ticketId}/assign` is `support.ticket.manage_any` (SUPER_ADMIN, TOHFA_ADMIN at `all`). MAIN_WH_ADMIN, SUB_WH_ADMIN, FARMER_ADMIN, FARMER and CUSTOMER are 403 at the permission check. The resolved scope also decides customer visibility (BR-91): an unknown ticket, a ticket of another customer, or a customer outside the scope is 404 with the same body, never 403.
2. The body is strict: `{ assignedToUserId: uuid | null }`, the key required (an empty body is 422, never an accidental un-assignment). `null` un-assigns. A user id must be an ACTIVE, not deleted user holding a current (not expired) role that grants `support.ticket.manage_any` at a scope other than `none`; otherwise 422 `VALIDATION_FAILED` with `errors["body.assignedToUserId"]`.
3. The ticket row is locked (`FOR UPDATE`) before the check; a `CLOSED` ticket is refused with 409 `INVALID_STATE_TRANSITION` (the farmer help-desk code).
4. A change sets `support_tickets.assigned_to` and `updated_at`, and writes ONE audit row `customer_support_ticket.assign` (entity `support_ticket`, `before`/`after` = `{ assignedToUserId, customerId }`, `changedFields` `[assignedToUserId]`, ids only) with the SAME transaction client. Sending the current assignee again is a no-op: no write and no audit row (idempotent replay). The response is the ticket detail after the change.
5. `assignedTo` (`{ id, name }` = user id and `users.full_name`, or null) is on the per-customer ticket list row, the central inbox row and the ticket detail, for every reader of the ticket (an `own` warehouse admin included). No contact detail, role or farmer field.
6. `GET /admin/customers/support-tickets` accepts `assignee` = `me` (the caller, from the token) | `unassigned` | a user id; anything else is 422. It narrows within the BR-91 visibility and never widens it.
7. App: the ticket detail shows an "Assigned to" row to everyone who can open it; the Assign / Reassign / Unassign control is offered only when the signed-in admin holds `support.ticket.manage_any` and the ticket is not CLOSED; the picker lists active SUPER_ADMIN and TOHFA_ADMIN accounts from the existing `GET /admin/accounts` directory (`role` + `status=ACTIVE`); a server refusal is shown. The inbox shows the assignee on each row and has All / Assigned to me / Unassigned chips alongside the status chips. Strings in English and Tamil.

**UNCONFIRMED defaults (owner to confirm).** (a) A CANCELLED ticket (BR-196) can still be assigned (only CLOSED is refused, as on the farmer side and as BR-97i for replies); (b) re-sending the same assignee writes no audit row; (c) the assignee picker lists holders by role (SUPER_ADMIN, TOHFA_ADMIN: the roles rbac.json grants the code to) because `/admin/accounts` has no permission filter; the server's check (rule 2) is the authority; (d) no notification is sent to the assignee.

**Failure mode if unenforced.** A warehouse admin re-routes tickets; a ticket is assigned to a customer, a farmer, a disabled account or an admin who cannot work the queue; a closed ticket is silently reopened in someone's queue; the assignee changes with no audit trail, or the audit claims a change that rolled back.

**Test contract.** API `apps/api/src/modules/customers/customers.support-assign.test.ts` (stub repo, recording executor, real middleware), every test named `BR-329: …`: SUPER and TOHFA assign in one transaction and get the detail; CLOSED 409 with nothing written; a non-permitted assignee 422 on the field; unknown / other-customer / out-of-scope ticket 404 with nothing written; one audit row on the transaction and none on the pool, with before/after; null unassigns without a permission lookup; the same assignee writes and audits nothing; the inbox filter (`me`, `unassigned`, uuid, absent); `assignedTo` on inbox row, list row and detail for `all` and `own`; repo SQL (update bound to ticket and customer, eligibility lookup, filter parameterised); routes (401; 403 MAIN, SUB, FARMER_ADMIN, FARMER, CUSTOMER; 200 SUPER, TOHFA), strict body, strict `assignee`. Amended: `customers.test.ts` route table, `customers.support-inbox.test.ts` BR-328g allow-list (now includes `assignedTo`). Mobile `apps/mobile/src/roles/admin/tests/br-329_customer_support_assign.test.ts`: the API call and body, the `assignee` query, the row and detail mapping, the gate, the picker filter, source wiring and en + ta parity.

---

## Open contradictions — DO NOT GUESS

| # | Topic | Requirements v1.0 says | Role & Feature Matrix v1.0 says | Codebase default | Status |
|---|---|---|---|---|---|
| 1 | Audit scoring scale (BR-04) | §2.1: "max 100 points" and tiers `<650 / 650-700 / 700-749 / 750+` in the same bullet | §9 repeats both verbatim | `rating_tier_config` now carries a second, later-`effective_from` generation with the client-confirmed 0-100 bands (`POOR`<50, `MODERATE` 50-69, `GOOD` 70-84, `EXCELLENT`>=85); the 2025-01-01 placeholder rows are kept as history, not read by `resolveTierForScore` any more | resolved for Farm Rating (BR-06), recorded for completeness |
| 2 | Automation (BR-38) | FR-F06/FR-F07: auto-reminders, system-suggested treatments, weather risk indicators; §2.2 automatic B2B/Horeca allocation | Principle 5: "All data is entered manually... No automated processes" | No advisory automation; only the three rule-enforcement jobs | requires client confirmation |
| 3 | Fulfilment model (BR-21) | §2.3 doorstep OTP at delivery hub, FR-C04 delivery slots + out-for-delivery, FR-A04 driver performance, module 14 drivers | Principle 9: "All orders fulfilled via warehouse pickup"; no driver or fleet feature anywhere | Pickup + 4-digit OTP only; delivery slot fields modelled but unused; no driver entity | **Partly resolved 2026-11-16** (owner): pickup AND home delivery with address + slot are offered (BR-161); drivers / out-for-delivery remain unbuilt (BR-21b) |
| 4 | Audit log scope for Main Warehouse Admin | §6.4: `View audit logs` MW = `Own` | §15: `View system audit logs` MW = `View` (all) | MAIN_WH_ADMIN = `own` (Ch.6 precedence), meaning ONLY its assigned warehouse: a Main admin with no assigned warehouse sees an empty list, and an entry with no warehouse never matches `own` (`apps/api/src/modules/audit-log/`, BR-30, BR-35) | **Resolved 2026-10-23** (owner decision: the assigned warehouse only, not all four) |
| 5 | Set warehouse capacity | §6.2: SA = Y, TA = Y, MW = Y | §7: SUPER_ADMIN only; TA = N, MW = N | SA/TA/MW may set (Ch.6 precedence); matrix is stricter. MW = all; the new capacity is not checked against current stock (BR-66) | requires client confirmation |
| 6 | Wallet write authority for MW/SW | §6.3 `Wallet management (customers)`: MW = Y, SW = Own | §8: manual credit/debit is SA/TA only; MW/SW get view | MW = all, SW = own (Ch.6 precedence) — the loosest reading of a money-moving grant | requires client confirmation, priority |
| 7 | Bank refunds for MW/SW | §6.3 `Process returns (RMA)`: MW = Y, SW = Y (blanket) | §6: bank refund SA/TA only; MW/SW limited to wallet refunds | Bank refund restricted to SA/TA (matrix adds detail Ch.6 omits) | requires client confirmation |
| 8 | Integration keys and raw DB export | §6.4 + FR-A01: SUPER_ADMIN manages integration keys and has emergency raw DB export, audit-logged | §15 + Principle 11: both are infra-level (EXT); no role manages them in-app | Permissions retained SA-only; no admin UI built | requires client confirmation |
| 9 | COD vs wallet-first (BR-17) | §2.3 wallet-first; FR-C04 payment methods include COD; Ch.11 open decision 17 asks whether COD is supported at all | Principle: wallet-first checkout enforcement; no COD row | Wallet-first only; COD not implemented (unchanged by the Sub Warehouse sales work of 2026-10-11, BR-85 to BR-98: a counter CASH sale is not COD) | requires client confirmation |
| 10 | B2B/Horeca allocation source (BR-13) | §2.2: automatic from consolidated inventory | §7: `Manage B2B/Horeca Manual allocation`, SA/TA full | Neither; B2B/Horeca order paths return 501 | requires client confirmation |
| 11 | Pickup OTP disclosure (BR-20) | FR-C05: "4-digit OTP shared with warehouse staff" | §6: `OTP shared with warehouse staff` = F for MW/SW and CU | OTP is customer-held; the verifying admin never receives it | requires client confirmation |
| 12 | Farmer application approval by Farmer Admin | §6.1 `Approve farmer applications`: FA = View | §2: `Approve farmer application` FA = N, with a separate view-only queue row | FA has read-only access, no approval path (behaviourally identical) | resolved, recorded for completeness |
| 13 | Object storage vendor | Ch.7/Ch.9: Azure Blob or Cloudinary | §15: AWS S3 or Cloudinary | Storage access is behind one adapter interface; no vendor SDK in domain code | requires client confirmation |
| 14 | Certificate eligibility for listing (BR-01 vs BR-02) | §2.1, as transcribed into this file, gave two different tests: BR-01 blocked a farmer "whose certifications are **all** expired", BR-02 refused listing "while a farmer has no verified, unexpired PGS or NPOP certificate". The listing gate implemented neither: it refused if ANY single certificate was expired or unverified, so an old expired certificate or a pending renewal blocked a farmer who held a valid one | Not the source of the conflict (BR-02 cites §9 / P7 only for manual verification) | Eligibility is per farmer: listing is allowed iff at least one certificate is VERIFIED, unexpired (`expires_on` >= Asia/Kolkata today) and PGS/NPOP; other expired, pending or rejected certificates never block. BR-01 and BR-02 are reworded so BR-02 is the governing test and BR-01 a subset of it. When nothing qualifies: `CERT_UNVERIFIED` if an unexpired certificate awaits verification, otherwise `CERT_EXPIRED` if one has expired, otherwise `CERT_MISSING`. **Gap closed 2026-10-05:** with no certificate at all, or only unexpired `REJECTED` ones, the live gate used not to refuse; only `farmers.is_market_blocked` did (`CERT_EXPIRED`, "Farmer market access is currently blocked."), so a farmer whose flag was false with no qualifying certificate (seeded or stale data) could still list. The gate now refuses these itself with 422 `CERT_MISSING` (BR-02f, BR-02g), whatever the flag says; the flag is still checked after it. `PATCH /listings/{id}` and admin approval have never checked certificates; still unchanged | **Resolved 2026-10-05** (user-confirmed: a valid certificate permits listing; a pending renewal must not block; a farmer with no certificate, or only rejected ones, must be refused with its own error). Still open: whether the edit path (`PATCH /listings/{id}`) and admin approval should check certificates |
| 15 | Soil classification bands (BR-40) | Not specified | Not specified | BR-40 says the bands live in `system_config`, but no authoritative values exist. Seven keys are read: `soil.classification.organic_carbon`, `.ph`, `.ec`, `.tds`, `.nitrogen`, `.phosphorus`, `.potassium`, each `{low, high, belowLabel, insideLabel, aboveLabel}`. The soil repo answers 503 naming the missing keys. Seeded by `db/migrations/0215_soil_classification_config.sql` (`ON CONFLICT DO NOTHING`; low and high are both inside): organic carbon 0.51-0.75 Low/Medium/High; pH 6.0-7.5 Acidic/Good/Alkaline; EC 1.01-2.0 Normal/Slight/Saline; TDS 0-500 Good/Good/High; N 280-560 Low/Medium/High; P 10-25 Low/Medium/High; K 110-280 Low/Good/High. EC low is 1.01, not 1.0, because the design puts exactly 1.0 dS/m in Normal and `ec_ds_per_m` is `numeric(5,2)`, so 1.00 is Normal and 1.01 is Slight. TDS `High` above 500 ppm is an owner-approved label that is not in the design (the design only defines Good for 0-500). Tests: `BR-40: ...` in `apps/api/src/modules/soil/soil.bands.db.test.ts` | **Resolved 2026-12-04** (owner approved the design values) |
| 16 | BR-53 display-only vs payout destination (BR-70) | Not specified | Not specified | BR-53 item 1: an account with a null `account_number_token` is display-only and cannot be a payout destination. Taken literally no account could be attached to a payout, which contradicts BR-53 item 4. Tokenisation is an open owner decision, so BR-70 checks ownership and soft-delete only and does not enforce this | requires owner decision (tokenisation) |
| 17 | Registration submit threshold (BR-69) | Spec: "GPS/FMB boundary — GPS capture with manual lat/lng fallback" | Not specified | Submit requires at least one farm location with a boundary or a GPS position (plus `ID_PROOF` and `FARM_DOC`). This is the implementer's reading of the spec. Whether `aadhaarLast4` and `dob` are required at submit is not decided | requires product confirmation |
| 19 | Revenue definition (BR-63) | No definition of "revenue" for finance reports | No definition | Orders with `payment_status = PAID`, `status IN (DELIVERED, PICKED_UP)` and `completed_at` not null, dated by the Asia/Kolkata day of `completed_at`; the database `order_status` enum has no `COMPLETED` value | requires client confirmation |
| 20 | Interim permission codes (BR-64, BR-65) | Not stated | No dedicated codes for these reads | Receiving report gated by `inventory.goods_receipt.record`; cash top-up report by `wallet.cash_topup.process`; system messages by `notification.own.view` / `notification.own.mark_read` | requires client confirmation |
| 21 | Sales report order statuses (BR-64) | Not stated | Not stated | The sales report counts every order status; it does not filter to completed or paid orders (unlike revenue, BR-63) | requires client confirmation |
| 24 | Sub Warehouse Admin cap and deactivation (BR-25, BR-81) | BR-25: "5 incl. standby" | Not stated | Read as 5 live admins per warehouse (`sub_wh_admin_max_per_warehouse`), not 5 platform-wide. No permission defines who may deactivate a Sub Warehouse Admin, so deactivation is not built | requires owner confirmation |
| 25 | Task/alert thresholds and gating (BR-77, BR-78) | Not stated | Not stated | `alert_batch_expiry_days` 7, `alert_capacity_utilization_percent` 90 (and `alert_snooze_max_hours` 168) seeded by `0052` are placeholders. `task.own.view` / `alert.own.view` are not gated per source: a user sees a task even if their role cannot act on it | requires owner values and decision |
| 26 | Export permission for Main and CSV layout (BR-76) | Not stated | `report.export.file` MW = `view` | `view` is allowed to export, while SPEC_GAPS #11 says the screens hide Export for `view`. The CSV column layout (long format, sections for aggregates) is the implementer's choice | requires owner confirmation |
| 27 | New permission codes (BR-74, BR-77, BR-79, BR-80, BR-82, BR-83, BR-84) | Not stated | No such rows | Added to `docs/rbac.json` as spec gaps pending owner approval (12 codes; `finance.expense.approve` and `finance.expense_category.manage` were removed on 2026-10-11 with BR-73): `finance.cash_close.manage`, `task.own.view`, `alert.own.view`, `warehouse.storage_location.manage`, `warehouse.profile.edit`, `auth.profile.edit_own`, `notification.own.admin_preferences`, `help.article.view`, `help.article.manage`, `admin.staff.manage`, `admin.staff.attendance.view`, `admin.staff.attendance.mark`. **Update 2026-12-11 (owner instruction, AWAITING OWNER SIGN-OFF):** a 13th code `admin.staff.attendance.correct` (Super all, Main own, everyone else none) was added, and SUB_WH_ADMIN was changed from none to `own` on `admin.staff.list_view`, `admin.staff.attendance.view` and `admin.staff.attendance.mark` (overturning the owner decision of 2026-10-11), so a Sub Warehouse Admin marks its own warehouse's attendance, today only (BR-84q, BR-84r); new error code `ATTENDANCE_PAST_DAY_LOCKED` (403). Later on 2026-12-11 (user instruction) the same code also gates correcting a recorded mark of today (BR-84t, new error code `ATTENDANCE_CORRECTION_LOCKED`, 403); no grant changed | requires owner approval (the 2026-12-11 Sub change needs explicit sign-off) |
| 28 | Admin notification categories (BR-82) | Not stated | Not stated | The 14 admin categories are stored preferences only: no admin domain event maps to them yet, so toggling one suppresses nothing | requires owner decision (event mapping) |
| 29 | Sub Warehouse sales and customers surface (BR-85 to BR-98) | Not stated | No such rows | Decisions D1-D11 were approved by the owner on 2026-10-11; the codes, error codes and schema below are the implementer's names for them and were **approved by the owner on 2026-10-11**, on condition that implementation, database and documentation agree (reconciled the same day: openapi enums now list `DISPATCHED` and wallet `CLOSED`; derived issue/ticket fields documented in BR-91h and BR-97; `support_messages` made append-only by migration 0066; `order_number_seq` owned by migration 0065; the reply route's double gate `customer.support_history.view` + `support.ticket.respond` kept by owner decision). New permission codes added to `docs/rbac.json` as spec gaps (12): `customer.detail.view`, `customer.purchase_history.view`, `customer.wallet.view`, `customer.issues.view`, `customer.support_history.view`, `sales.sale.create`, `sales.history.view`, `sales.dashboard.view`, `sales.market_day.view`, `sales.horeca.view`, `sales.b2b.view`, `payment.record` (Sub = `own`, Super Admin and TOHFA Admin = `all`, Main = `own` on the `*.view` codes and `none` on `sales.sale.create` and `payment.record`; Farmer Admin, Farmer, Customer = `none`). New error codes: `SALE_PRICE_CHANGED` (409), `SALE_STOCK_CHANGED` (409), `WALKIN_WALLET_NOT_ALLOWED` (422), `PAYMENT_PENDING` (409), `PAYMENT_AMOUNT_INSUFFICIENT` (422), and `SALE_CHANNEL_NOT_SUPPORTED` (501) only if no existing not-implemented code applies. New schema (migrations 0059+): `orders.channel` value `DIRECT`; `orders.customer_id` nullable with `walk_in_name`, `walk_in_mobile` and the one-identity CHECK; `sale_payments`; append-only `sale_attempts`; the gap-free invoice number counter; `system_config` keys `retail_gst_rate_percent` (0) and `active_customer_window_days` (90). Existing codes reused: `customer.list.view`, `support.ticket.respond`. D9 (masked mobile for `own` scope) overrules BR-64d for the customer list and detail only; the customers report keeps BR-64d. GST rounding (per invoice, half-up) is the implementer's choice. COD behaviour (contradiction 9) is unchanged by this work: no COD payment method exists in a sale | **Resolved 2026-10-11** (decisions and codes approved by the owner) |
| 30 | Who may disable an admin account (BR-110) | Not in this repository (Ch.6 unavailable) | §10 `Disable admin account`: rbac.json grants SA = all, TA = conditional, FA = conditional, MW = none, SW = none, but its source note reads "TA/MW restricted to roles below their own" | Grants implemented as written in `docs/rbac.json` with `LOWER_ROLES_ONLY` by role level: TA may disable FA/MW/SW accounts, FA may disable SW accounts only, MW none. The contradicting source note was reworded on 2026-10-23 to record the decision; no grant changed | **Resolved 2026-10-23** (owner decision: keep the grants exactly as written) |
| 31 | Admin promotion workflow (BR-114) | §5.3 FR-A01 (via rbac.json): SUPER_ADMIN approves or rejects a warehouse admin promotion; no workflow, eligibility, or who may request | §10 `admin.promotion.approve` SA only; no create/list/reject rows | Owner decision 2026-10-23: create the request table. Implemented: `promotion_requests` (migration 0074), approve (BR-114) and, on the owner request of 2026-10-23 for a create path, create/list/read/reject (BR-117) with new spec-gap codes `admin.promotion.request` and `admin.promotion.view` (SUPER_ADMIN and TOHFA_ADMIN `all`) and `admin.promotion.reject` (SUPER_ADMIN only, mirroring approve). UNCONFIRMED defaults: who may request (SA and TA); target roles limited to SUPER_ADMIN, TOHFA_ADMIN, MAIN_WH_ADMIN (a FARMER_ADMIN needs a zone, a SUB_WH_ADMIN a warehouse, which a request does not carry); `fromRole` derived as the target's highest live role (a tie is 409); a LOWER_ROLES_ONLY check against the requester's own level; `reason` required; the old role is ended, not kept; the target's sessions are revoked on approval; self-request and self-decision are refused; decision notes are optional | requires owner confirmation (who may request, target roles, the defaults listed) |
| 32 | Admin customer list filters (BR-115) | Not stated | Not stated | The mobile asks for grade, crop, date and sort filters on the customer list. `customers` has no grade column, so `grade`, `crop` and `from`/`to` are read as "bought produce of this grade / this crop / in this window" on one purchase line (non-cancelled, non-unpaid order). `sort` offers name, registration date, lifetime value and order count. Issues are return requests, tickets are support tickets | requires owner confirmation (whether a customer grade or tier was meant) |
| 33 | Two admin roles on one account (BR-135) | Not stated | Not stated | The owner rule of 2026-11-02 said only FARMER_ADMIN may hold two roles and left open whether an admin role may be combined with another (the dev user `multirole@tohfa.test` held TOHFA_ADMIN + FARMER_ADMIN), whether FARMER_ADMIN may be combined with CUSTOMER and whether FARMER may be combined with CUSTOMER. Implemented now: one role per account except any combination of FARMER, FARMER_ADMIN and CUSTOMER (`docs/rbac.json` `allowedRoleCombinations`); admin + admin and the four staff admins with any other role are refused (migration 0083); `multirole@` is removed from the dev seed | **Resolved 2026-11-03** (owner decision: only FARMER + FARMER_ADMIN, FARMER + CUSTOMER and FARMER_ADMIN + CUSTOMER may be held together, hence all three; nothing else, so TOHFA_ADMIN + FARMER_ADMIN is not allowed) |
| 34 | Community planting aggregate for farmers (BR-136 vs BR-36) | Not available in this repository (no Ch.6 row for a cross-farmer view) | P8 / BR-36: "no cross-user visibility in either app, in any direction"; no community-view row | Built as an anonymised k-anonymous aggregate only (BR-136), now ENABLED: `farmer.community.view_planting_summary` is granted to FARMER with `all` scope (`docs/rbac.json`), and `system_config.community_planting_min_farmers` is shipped as k=5 (migration 0213, owner-approved default). The k-anonymity threshold suppresses any crop with fewer than 5 distinct farmers, so no individual farmer identity crosses (BR-136d) and BR-36 is satisfied. The TOHFA Calendar / Produce Calendar screen calls the endpoints and renders real aggregate data. UNCONFIRMED implementer defaults inside the aggregate: active = `PLANNED`/`GROWING`; quantity = expected yield; month = month of `planted_on` (not growing-season overlap); approved farmers only; region = normalised farm taluk. Residual risk: differencing across overlapping slices (e.g. all regions minus one region) is not prevented. The screen's "Customer wishlist demand" list is NOT built: no wishlist table exists, and the section is hidden rather than showing invented figures | **Resolved 2026-12-02** (owner decision: the view is allowed under BR-36 because the k-anonymous aggregate reveals no individual farmer; FARMER gets the permission with `all` scope; k=5; the implementer defaults listed are unconfirmed; wishlist data source is still open) |
| 35 | Crop nutrient requirement targets and status bands (BR-56f, NPK Contribution screen) | Not stated | Not stated | `GET /farmers/me/crops/:farmCropId/npk-contribution` returns only the cumulative N, P and K applied (kg); no table, `system_config` key or endpoint holds a per-crop nutrient requirement (kg per area), nor the bands that would colour a nutrient as low / medium / met or raise a "running low" alert. The design shows "REQUIREMENT MET" percentages ("16 of 40 kg/ha"), coloured bars and an "N of 5 nutrients running low" alert (also Magnesium and Sulphur, which the API does not total); the rejected PR #160 hard-coded per-crop targets (carrot 40/30/50, tomato 65/45/70, cabbage 55/35/60 kg) and 50% / 80% bands in the screen. Implemented now: no targets are invented; the screen shows the real N/P/K totals and contributing inputs, and the requirement section is a neutral "targets are not set" note with no percentage, band, alert, Magnesium or Sulphur. It is also unconfirmed whether the phosphorus and potassium totals are P₂O₅ / K₂O (as the screen labels them) or elemental P / K | requires owner to supply per-crop targets (unit, per-area basis, which nutrients) and the band thresholds, to be stored in `system_config` or a reference table |
| 36 | Manual farmer rating edit (BR-06, BR-04, BR-35) | Reqs 6.1 (via rbac.json `conflicts`): SUPER_ADMIN all, TOHFA_ADMIN all, FARMER_ADMIN own zone | Not separately stated | `farmer.rating.edit` reinstated 2026-11-09 by owner decision ("Edit Rating: super admin and tohfa admin can edit"): SUPER_ADMIN and TOHFA_ADMIN `all`, every other role `none` (reqs 6.1's FARMER_ADMIN own-zone grant is NOT restored). Status: reinstated by owner decision, details open. No endpoint exists yet; the mobile Save is not wired. UNDECIDED, none of it implemented or assumed: (a) which values are editable (the 10 category scores, the overall score, or something else); (b) whether a reason is mandatory; (c) whether each edit is audit-logged (BR-35); (d) how an edit interacts with the rating computed from completed INTERNAL audits (BR-04/BR-06): whether it overrides the computed rating, and for how long | requires owner decision (a to d) |
| 37 | Produce calendar permission scope (BR-142 vs rbac.json description) | produce.calendar.view_consolidated description says "across all farmers" | Docs / BR-108a scope confinement | The permission description in docs/rbac.json says "across all farmers" (matrix §3), but the admin screens show farmer names and the endpoint scope follows BR-108a (owner decision: Farmer Admin sees only farmers in its own assigned zones; Sub WH Admin only its warehouse's zones; Main WH, Tohfa Admin and Super Admin see all). Farmer and Customer roles have no grant (403). The rbac.json description text is left unchanged | **Resolved 2026-11-10** (owner decision, P1 of the Produce Calendar API prompt: scope follows the BR-108a pattern) |
| 38 | First-password creation scope (BR-142 vs BR-81a, BR-112c) | Not stated | Not stated | The owner's rule (2026-11-10) speaks of first-time users. Implemented for every account whose `/auth/me` says `hasPassword: false`, whatever its role and however it signed in: OTP, session restore, or a social login of an OAuth-only account. BR-81a and BR-112c say an admin created with no password "signs in only after the forgot-password flow"; `POST /auth/otp/verify` (unchanged, pre-existing) already issues tokens to any existing account for an OTP challenge, so such an admin can now sign in by OTP and is sent to Create Password. Setting the first password reuses `auth.password.change_own` (granted to every role) instead of a new permission code, and revokes no session. The password policy is the existing one (10 to 128 characters, no complexity rule) | requires owner confirmation (whether admins and OAuth-only accounts should be routed to Create Password, whether OTP sign-in should be allowed for admin roles at all, and the password policy) |
| 39 | Warehouse staff personal details (BR-295) | Not stated | Not stated | Implemented defaults pending owner sign-off: (a) NO staff government ID number is stored (only type and name on the ID): should one be stored, and if so masked like Aadhaar (BR-33)? (b) date of birth and every other detail are visible in the detail read to anyone with `admin.staff.list_view` (SA, TA, Main) — should it be narrower? (c) personal data stays on the row after deactivation (soft delete keeps everything): what retention / erasure applies? (d) the older follow-up routes still store a full bank account number (`POST`/`PUT .../bank-account`) and a plaintext `document_number` (`POST .../documents`), unlike BR-53 / BR-33 | requires owner decision |
| 40 | Admin login account details (BR-297) | Not stated | Not stated | Implemented defaults pending owner sign-off: (a) the user chose to collect the admin's ID proof NUMBER (and dropped the name on the ID); only its last 4 characters are stored and shown, as BR-33 / BR-53 do, the full number is validated by type and discarded: owner to confirm whether full storage, encrypted storage, or no storage at all is required, and whether format-only validation (no Aadhaar checksum) is enough; (b) "email for login": the email is stored (unique among live users, lower-cased) but sign-in and password reset stay by mobile + SMS OTP; should `POST /auth/login` / `POST /auth/forgot-password` accept an email, and must the email first be verified (an OTP to the address, as BR-160 does for customers)? (c) the details are visible in `GET /admin/accounts/{id}` to every holder of `admin.staff.list_view` or `role.definition.view`: narrower? (d) should the emergency number be refused when equal to the account's own mobile? (e) the API keeps `email` optional (older callers); should it be required for every admin login? | requires owner decision |

---

## Rules NOT enforced in Track 1

Chapter 2 contains roughly 33 discrete client-locked rules. Track 1 enforces 14 of them server-side with tests (BR-01, BR-02, BR-04, BR-06, BR-07, BR-08, BR-10, BR-11, BR-12, BR-16, BR-17, BR-18/BR-19, BR-20, BR-28/BR-29/BR-30/BR-31). The rest are listed here so the gap is a decision, not a surprise.

| # | Rule | Source | Rule ID | Why not enforced in Track 1 |
|---|---|---|---|---|
| 1 | 4 audits per year, one per quarter | §2.1 | BR-03 | Moved into Track 1 on 2026-10-01 (Audit module; see BR-03) — row kept for history |
| 2 | Major violation red-flag threshold | §2.1 | BR-05 | Count and manual flag are stored (Track 1, 2026-10-01); the automatic red-flag rule stays deferred because the rule as written is inverted |
| 3 | Farmer-side certification entry, renewal tracking, expiry countdown | §2.1 | BR-01/BR-02 | Enforcement is server-side in Track 1, but the farmer-facing entry screens ship with the Farmer app (Track 2) |
| 4 | B2B/Horeca allocation from consolidated inventory | §2.2 | BR-13 | Only the Online channel is in scope; source contradiction unresolved |
| 5 | Four sales channels | §2.2 | BR-15 | Amended 2026-10-11 (owner decision D1): Market, and the new Direct channel, are now enforced for the Sub Warehouse Admin through BR-85 and BR-95 (row kept for history). Horeca and B2B creation are still not enforced (501); each needs its own order, pricing and invoicing path |
| 6 | Farmer subscription Rs 500/year and free-tier limits | §2.2 | BR-14 | Billing module is Phase 2; free-tier limits are undefined in both documents |
| 7 | Dual fulfilment / home delivery with slots | §2.3 | BR-21 | Since 2026-11-16 delivery checkout with address + slot is enforced (BR-161); driver routing / out-for-delivery still not built |
| 8 | Live order tracking beyond packed/picked-up | FR-C04 | — | Dispatch and out-for-delivery states belong to the delivery model that is not in scope |
| 9 | Rate & review, tags, one-tap reorder | FR-C05 | — | Customer app Phase 5 screens; no backend dependency in the golden thread |
| 10 | RMA issue category taxonomy, customer support-ticket lifecycle | FR-C05, matrix §6 | — | The return/inspect/approve/refund workflow itself is now enforced (BR-61, `apps/api/src/modules/returnRequests/`); a free-text `reason` stands in for a structured issue-category list, and the bank refund is a status + manual hand-off, not a tracked ticket. Issue categories and a support-ticket lifecycle around that are still Phase 2-3 |
| 11 | Each warehouse has its own Sub Warehouse Admin (5 incl. standby) | §2.4 | BR-25 | Modelled in `user_roles`; no staffing management UI |
| 12 | Main Warehouse Admin oversees all 4 warehouses | §2.4 | — | RBAC grants exist; the consolidated MW dashboard is Phase 3 |
| 13 | Inter-warehouse transfers restricted to MW + SA | §2.4 | BR-26, BR-102 | Backend built 2026-10-12 as DERIVED rule BR-102 (create, high-value approval, dispatch, receive with shortfall, cancel, scoped reads); the high-value threshold and the shortfall handling are UNCONFIRMED defaults. No UI in this scope |
| 14 | Warehouse capacity limits and quotas/targets | §6.2, FR-A04 | — | Contested authority (contradiction 5); no capacity model until resolved |
| 15 | Stock verification (physical count vs system) | §6.2 | BR-107 | Moved into Track 1 on 2026-10-14 as DERIVED rule BR-107 (record a count, raise a COUNT_CORRECTION adjustment for the variance, scoped reads); a dispute workflow and a variance report are still not built. Row kept for history |
| 16 | Quality counter-offer at goods receipt | matrix §7 | BR-10 | Repaired 2026-10-11 as an UNCONFIRMED default: it is a round of the listing negotiation (shares the 4-round limit and the one-PENDING-offer rule); what happens to the receipt, purchase order and payout after the farmer answers is not specified (see the BR-10 note) |
| 17 | Market day scheduling per warehouse | matrix §5 | — | Belongs to the Market sales channel, which is Phase 3 |
| 18 | GDPR data export and account deletion requests | matrix §15 | — | Absent from the Requirements document entirely; needs a retention policy first, which no document states |
| 19 | Advisory automation (reminders, treatments, weather risk) | FR-F06/F07 | BR-38 | Blocked on contradiction 2 — do not build either way until the client answers |

Farm rating, 10 categories x 10 points (BR-06), its Farmer-Admin-own-zone edit predicate, and the Farm Rating tier scale (BR-04) moved OUT of this table and into Track 1 on 2026-09-17 — see BR-04 and BR-06 above and `apps/api/src/modules/farm-ratings/`. The Farmer-Admin edit predicate went away on 2026-10-01 with the manual rating edit itself (ratings now come from completed INTERNAL audits only). The manual rating edit was reinstated as a permission for SUPER_ADMIN and TOHFA_ADMIN only on 2026-11-09 (see BR-06 and *Open contradictions* #36); the Farmer-Admin predicate stays removed.

The RMA return/inspect/approve/refund workflow (BR-61) moved OUT of this table and into Track 1 on 2026-10-07 — see BR-61 above and `apps/api/src/modules/returnRequests/`. Row 10 above is narrowed accordingly: issue-category taxonomy and the support-ticket lifecycle remain deferred, the refund workflow does not.

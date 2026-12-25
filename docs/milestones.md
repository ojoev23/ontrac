# Ontrac milestones

**M5 is ready for review.** The M5 migration is installed on the development Supabase project.

[Specification](spec.md) · [Six decisions](decisions.md) · [Original build plan](https://chatgpt.com/space/page_2a4c8c571c54819183e45ed3a663ec50) · [Original specification](https://chatgpt.com/space/page_b864cea1d8248191b44ebb82e1fa0ec9)

| Milestone | What you review | Status |
|---|---|---|
| M0 | Project docs and six approved decisions | **Accepted** |
| M1 | Questionnaire and results preview | **Accepted** |
| M2 | Allocation and comparison math | **Accepted** |
| M3 | Live SnapTrade accounts and holdings | **Accepted** |
| M4 | Sector coverage and corrections | **Accepted** |
| M5 | Saved analyses | **Ready for review** |
| M6 | Deployed app and reviewer access | Pending |

Review milestones in order. Mark **Accepted** after explicit approval. Record blockers and evidence here. M1 and M2 can use internal test data.

## M0 review

- [x] Verified `ojoev23/ontrac` on `main`. The checkout had no existing project files to reconcile.
- [x] Checked the docs against the handoff, including the four mixes, six profiles, example edits, status order, sector math and links.
- [x] User reviewed and accepted M0. [Examples](spec.md#six-examples)

<details>
<summary>Milestone checks</summary>

### M1. Questionnaire

- [x] Locked dependencies. Type check and production build passed on Node 24. Webpack builds in the local environment.
- [x] Four Chrome tests passed across the three goals, covering validation, Back, edits, refresh, branch changes, risk confirmation and holdings-only preview.
- [x] Checked desktop and mobile previews visually, keyboard focus in the flow, and automated accessibility on the mobile preview.
- [x] User reviewed and accepted M1.

### M2. Allocation math

- [x] **49 unit tests passed.** Covered all six profiles, exact cutoffs and the next day, leap-day clamping, tied limits, paused results, incomplete and zero-value portfolios, and sorting before rounding.
- [x] **6 Chrome tests passed.** The test holdings show 60/30/10. A house date seven years out gives 50/40/10 and gaps of +10, −10 and 0 points. Moving it to two years gives 0/0/100. Editing only the contribution keeps the same mix.
- [x] Type check, production build and the mobile preview accessibility scan passed.
- [x] User reviewed and accepted M2.

### M3. Live SnapTrade

- [x] **64 tests passed**, including a disposable PostgreSQL 16 database with the migration applied and the restricted runtime role. Provider fixtures verified state, canceled and reused callbacks, draft transfer, two-user ownership, token rotation and revocation, and selected totals changing from $300 to $80. Unit tests verified PKCE, nonce, identity claims, missing USD valuations, cash handling, reconciliation and empty accounts.
- [x] **7 Chrome tests**, type check and production build passed. The new browser check used account fixtures to verify selection, retry, disconnect and retained answers.
- [x] Verified the Supabase runtime role can access all six tables. The user connected through Test OAuth and saw holdings and cash. The first comparison omitted ETF values and failed reconciliation.
- [x] Added the approved ETF valuation rule. All 66 tests passed, including fractional ETF shares, cash counted once and a mismatched account total. Type check, build and the SnapTrade Chrome fixture passed. The fixture showed ETF dollars in Unknown.
- [ ] Rerun the connected account after the ETF fix and confirm holdings plus cash match the reported total within tolerance.
- [ ] Verify live cancellation, consent scopes, token refresh and revocation.
- [ ] Compare holdings, cash and per-account USD totals against a connected test brokerage. Confirm dates, disabled/cached data, cash-equivalent reporting and any fund values the API can verify. Repeat account isolation with two real Personal users.
- [x] User accepted M3 and authorized M4.

### M4. Sector coverage

- [x] Checked live TickerInside data using public identifiers and synthetic amounts. AAPL maps to Technology. VOO contributed $396.98 to Technology per $1,000. AOR supplied no verified asset split and stayed Unknown. BND mapped to bonds. [AAPL](https://tickerinside.com/stock/aapl/) · [VOO](https://tickerinside.com/etf/voo/) · [AOR](https://tickerinside.com/api/v1/fund/aor.json) · [BND](https://tickerinside.com/api/v1/fund/bnd.json)
- [x] Verified the 70/30 benchmark with VTI dated 2026-09-30 and VXUS dated 2026-10-31. The blend was 92.36% classified by sector with 7.64% Unknown. QQQM was dated 2026-08-31 and triggers the 90-day flag. [VTI](https://tickerinside.com/etf/vti/) · [VXUS](https://tickerinside.com/etf/vxus/) · [QQQM](https://tickerinside.com/etf/qqqm/)
- [x] **76 tests passed** with disposable PostgreSQL. Covered the hand checks, ambiguous instrument matches, public-only requests, outage fallback, cash-only targets, corrections through refresh, reset, and isolation between users. Type check and production build passed.
- [x] **7 Chrome tests passed** on the M4 candidate. The connected-account fixture covered editing a mixed fund, updating the sector comparison and resetting to the imported classification.
- [x] Applied [the M4 migration](../db/migrations/002_classifications.sql) in Supabase. Verified both tables, app permissions, and row-level security. A rolled-back test confirmed the app can insert and update the cache. Without an owner set, no corrections were visible.
- [ ] Compare a connected account in the signed-in browser. Record portfolio coverage and any missing or ambiguous holding, then verify a correction survives refresh and reset restores the import.
- [x] User reviewed and accepted M4.

### M5. Saved analyses

- [x] **77 tests passed** on PostgreSQL 16 with provider fixtures. Verified immutable snapshots across answer edits, changed holdings, classification reset, and disconnect. Opening a snapshot made no provider calls. A second user could not list, open, edit a copy of, or delete someone else’s analysis.
- [x] **8 Chrome tests passed.** Covered saving by name, reopening, editing a copy, starting a blank goal, retaining saved history, and the order of asset mix, stock sectors, and explanation. Type check and production build passed on Node 24.
- [x] Applied the migration twice on a disposable PostgreSQL database. An existing draft kept its ID and revision and remained active.
- [x] Verified the [M5 migration](../db/migrations/003_saved_analyses.sql) on Supabase. Both draft columns and the owner policy are in place. The app can read, insert and delete saved analyses, and has no update permission.
- [ ] Review save, reopen and edit a copy with a connected account.

### M6. Deployment

- [ ] Review SnapTrade requirements and US advice obligations with appropriate expertise before release. Check hosting eligibility and database availability.
- [ ] Deploy over HTTPS. Verify the registered callback, reviewer capacity within the Test app limit and the full flow in a fresh session.
- [ ] Repeat key calculations, account and privacy checks, saved history and recovery. Try mobile, desktop and keyboard use.
- [ ] Demo a goal from account connection to saved results. Show a change that moves the mix and one that leaves it unchanged. Review the URL, description, methodology and limitations. Submit only when directed.

</details>

At each review, share the result, how to open it, what passed, what is pending and what to try. Save a recoverable checkpoint before moving on.

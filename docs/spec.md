# Ontrac product specification

**Ontrac checks one portfolio against one reference mix for one goal.** It covers retirement, a house down payment and custom savings, using USD.

[Original specification](https://chatgpt.com/space/page_b864cea1d8248191b44ebb82e1fa0ec9) · [Build plan](https://chatgpt.com/space/page_2a4c8c571c54819183e45ed3a663ec50) · [Decisions](decisions.md) · [Milestones](milestones.md)

## How it works

1. Answer questions and review the goal.
2. Connect SnapTrade, then choose accounts. **Each chosen account counts in full.**
3. See the asset mix first, then stock sectors, then the reasons for the result.
4. Edit answers, change accounts, save the analysis or start another.

Show totals, coverage, dates and assumptions with the comparison. Explain what changed after an edit. Use “reference allocation” and “difference.” Goals can reuse accounts, so their balances cannot be added together.

Amounts are context for the goal. This version compares allocations. Projections, withdrawal estimates, tax planning, security selection, trading, manual balances, multi-goal views, model comparisons, glossary buttons and public sample portfolios are outside scope. Test data is internal.

## Pick the reference mix

**Use the lowest stock limit** from timing, risk willingness and ability to absorb losses. This is `allocation-v1.0`.

| Mix | Stocks | Bonds | Cash / short-term | US / non-US stocks as % of total |
|---|---:|---:|---:|---:|
| S0 | 0% | 0% | 100% | 0% / 0% |
| S20 | 20% | 50% | 30% | 14% / 6% |
| S50 | 50% | 40% | 10% | 35% / 15% |
| S70 | 70% | 25% | 5% | 49% / 21% |

| When the money is needed | Stock limit |
|---|---:|
| House or savings, within 36 months | 0% |
| Over 36 through 60 months | 20% |
| Over 60 through 120 months | 50% |
| Over 120 months | 70% |
| Retirement withdrawals underway or within 60 months | 50% |
| Retirement withdrawals after 60 months | 70% |

- **Timing.** Use the earliest confirmed spending date for the whole house or savings balance. Let users edit flexible dates. For retirement, use regular withdrawals. Add calendar months to the local analysis date. Clamp to month end and keep exact boundaries in the shorter band.
- **Willingness.** Preserve the balance, accept small swings, moderate swings or large swings → 0%, 20%, 50% or 70%.
- **Capacity.** Pause if essentials are at risk. Otherwise, no reserve → 20%. Partial reserves, uncertain income with essentials covered or goal changes after a loss → 50%. Apply the lowest limit. Adequate reserves, dependable support and a manageable loss together → 70%.

Save the local analysis date, effective date or withdrawal status, all three limits, every binding reason, weights and version. Freeze the date for saved results. Use the new local date when recalculating. The same answers, date and version give the same result.

The bands can cause jumps. Ontrac’s rules have no independent suitability validation. Even low-stock and short-term holdings can lose value.

### When to pause

Check these in order. For a pause, return a null `model_id`, a reason and an edit action. Portfolio data has its own status.

| Selection status | When |
|---|---|
| `needs_answers` | Required answer missing, or unsure outside the high-risk scenario |
| `needs_clarification` | Invalid dates or a high-risk answer that needs confirmation |
| `needs_review` | Loss, debt or income interruption could force an unplanned sale to pay essentials. Offer a holdings-only view. Planned retirement income alone is fine. |
| `needs_separate_goal` | Retirement money also funds a separate one-time expense. Offer dedicated accounts or another goal. |
| `selected` | Answers are eligible. Pick a mix. |

A holdings-only view can show available current percentages. Targets and gaps are blank.
Choosing Unsure lets users continue to Review and preview holdings. Confirm uncertain answers before showing a reference comparison.

## Six examples

Use **2026-12-19**. Unless overridden, assume no earlier or separate expense, adequate reserves, dependable support, manageable losses and confirmed risk answers. Limits are timing / willingness / capacity. Results are stocks / bonds / cash in percent.

| Profile | Inputs | Limits | Expected outcome and reason |
|---|---|---|---|
| A | Retirement, first withdrawal 2056-12-19, high willingness, $800/month | 70 / 70 / 70 | S70, 70/25/5. All three tie. |
| B | Retirement, withdrawals started, low willingness, dependable outside income | 50 / 20 / 70 | S20, 20/50/30. Willingness binds. |
| C | House, $60,000 on 2028-12-19, high willingness, $1,000/month | 0 / 70 / 70 | S0, 0/0/100. Near-term use binds. |
| D | House, $100,000 on 2033-12-19, moderate willingness | 50 / 50 / 70 | S50, 50/40/10. Timing and willingness tie. |
| E | Savings, $80,000 on 2041-12-19, high willingness, no separate reserve | 70 / 70 / 20 | S20, 20/50/30. Reserve limits capacity. |
| F | Savings, $25,000 on 2036-12-19, earlier use confirmed without a date | Not evaluated | `needs_answers`, null model. Ask for first use. |

**Try D.** Move the purchase to 2028-12-19. The earlier date changes S50 to S0. Change only the contribution next. The result stays S0 because contributions are context.

## Questionnaire

**Goal → Timing → Risk → Review** · `questionnaire-v1.0`

Show progress, Back/Next, inline errors and optional labels. Review shows the effective date, missing answers and edit controls. Keep drafts through Back and authorization. Keep shared answers when switching goals and confirm before clearing branch fields. Clear hidden answers and reset risk confirmation when willingness changes.

<details>
<summary>Exact questions, answers and validation</summary>

Require deliberate answers for every active required field. Optional blanks are null. Money uses USD with up to two decimal places.

| Goal question | Field and behavior |
|---|---|
| What are you investing for? | `goal_type` selects retirement, house down payment or custom savings amount. |
| Name this goal | Optional `goal_name`, up to 80 characters. Show an editable goal-type label when blank. |
| How much do you expect to add each month? | Optional `monthly_contribution_usd` ≥ 0. Context only. |
| How much do you want for the down payment? | House only. Optional `target_usd` > 0 when supplied. Context only. |
| How much do you want to save? | Custom savings only. Required `target_usd` > 0. Defines the goal without affecting the mix. |

| Timing question | Branch, choices and validation |
|---|---|
| When will you start taking regular income from these investments? | Retirement. “Already started” sets `withdrawal_started` true and leaves `withdrawal_date` null. Otherwise require today or later, even for a retired person. |
| Will you also use this same money for a separate one-time expense? | Retirement. `separate_expense` takes yes, no or unsure. Yes requires a separate goal. |
| When do you plan to buy? | House. Require a future `target_date`. |
| When do you want the money available? | Custom savings. Require a future `target_date`. |
| Will you need any of this money sooner? | House and savings. `early_use` takes yes, no or unsure. |
| When will you first need it? | If yes, require `early_date` on or after today and strictly before `target_date`. It governs the entire balance, including staged spending. |

| Risk question | Choices and effect |
|---|---|
| How much risk are you comfortable taking for this goal? | `willingness` maps preserve the balance, accept small swings, accept moderate swings and accept large swings for more growth potential to 0%, 20%, 50% and 70% respectively. Unsure requires an answer. |
| If $10,000 fell to $8,000, would you still be comfortable with that choice? | Only for large swings. Require `loss_response` of yes, no or unsure. For no or unsure, revise willingness or explicitly confirm it with `risk_confirmed` after review. This illustrates a decline without promising recovery or setting a maximum loss. |
| If your investments fell substantially, what would change? | `loss_capacity` takes I could struggle to pay essentials (pause), I would need to adjust my goal (moderate), I could keep my plans (high) or unsure. |
| How much emergency money do you have outside this goal? | `reserve` takes none (low), some but less than I need (moderate), enough for my circumstances (high) or unsure. The user judges adequacy. |
| Could a drop in income or a required debt payment force you to sell unexpectedly to cover essentials? | `forced_sale_risk` takes yes (pause), income is uncertain but essentials are covered (moderate), no, I have dependable support (high), or unsure. Count pensions and other support. |

</details>

## Incomplete portfolio data

**Show what we know.** Keep unclassified holdings visible. Pause if a selected holding has no USD value or the portfolio cannot be compared reliably.

| Comparison status, in order | What to show |
|---|---|
| `unsupported` | Negative holdings or cash, derivatives or leverage. Show inventory and why comparison is unavailable. |
| `unvalued` | Missing USD value. Show the affected holding and known subtotal. Hide percentages and gaps until resolved or the account is excluded. |
| `needs_reconciliation` | Calculated and reported account totals differ by more than the greater of $1 or 0.1% of the reported total. Show both and ask for refresh or review. |
| `empty` | Fully valued portfolio is zero. Hide percentages. |
| `partial` | Classification, sector data or the applicable benchmark has gaps. Label the available view and show coverage. |
| `ready` | Portfolio data supports the applicable comparisons. A paused goal still has no reference. |

Keep all warnings, even when one status takes priority.

<details>
<summary>Asset and sector calculations</summary>

### Assets

- Add selected, deduplicated USD holdings and cash. Record positions skipped because SnapTrade already counts them as cash (`cash_equivalent`). Keep reported and calculated totals.
- Prefer the verified broker USD value. For simple long stocks and ETFs, label shares × verified USD price and check the account total. Keep ETF values in Unknown until the asset split is verified. Missing values are null with reasons. V1 uses no FX conversion or assumed multipliers.
- Apply verified fractions across stocks, bonds, cash / short-term, Other and Unknown. Cash includes money-market funds, cash equivalents and verified Treasury bills with up to one year left. Bond funds stay in bonds.
- Divide category value by total USD for its share. Include valued Unknown in the total. Other has a 0% target. Put Unknown below ranked rows with no target or gap and an action to correct it.
- Show classified USD ÷ total USD as coverage. Mark a direction uncertain if unknown assets could change it.
- Gap = current share minus reference, in percentage points. Sort by absolute unrounded gap. Break ties by stocks, bonds, cash, Other or alphabetically for sectors. Keep the sign and round for display.
- Store validated user corrections by owner and verified instrument. Label them, retain through refresh, reset to imported data and rematch changed identities. A correction cannot change holding values, hide leverage or rewrite a snapshot.

### Sectors

- Look up lowercase symbols server-side at `/api/v1/sec/{ticker}.json` or `/api/v1/fund/{ticker}.json`. Send only public identifiers. Match by ticker plus exchange or another verified ID.
- Version the same 11-sector mapping for stocks, funds and benchmarks. Keep generic labels, conflicting IDs and unverified splits Unknown. Require a verified asset split for mixed funds, funds of funds and mutual funds. Assign cash only with evidence.
- Equity USD = holding USD × known stock fraction. A sector’s USD = equity USD × that sector’s share of equity. For TickerInside `breakdown.sectors_pct`, use holding USD × sector share of the **whole fund**. Apply the stock fraction once.
- Divide by total confirmed equity. Keep unclassified equity in that total. Coverage is classified equity ÷ confirmed equity. If asset splits are incomplete, label the denominator “confirmed equity.”
- Blend 70% VTI and 30% VXUS after dividing each fund’s sectors by its own stock share. Keep unknown shares and show source dates and coverage on both sides. S0 has no sector target. If either side has no equity or a benchmark denominator is unusable, show only available exposure. Unavailable targets and gaps are null.
- Label partial differences as observed gaps. A sector can range from its known share to that share plus unknown equity. If the two ranges overlap, mark the direction uncertain.
- Cache for 24 hours. Flag data over 90 days old or undated. Keep the last good dated snapshot on outages, otherwise show Unknown. Show source and fetch dates separately, label cached data and show “update time unavailable” when needed.
- Use approved current calculated figures. Exclude bulk issuer files, third-party prices, history archives and flows. Credit TickerInside and retain source URLs, dates, license and adjustments. [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

### Hand checks

| Case | Expected |
|---|---|
| $6,000 stocks, $3,000 bonds and $1,000 cash against 50/40/10 | 60/30/10, gaps +10, −10 and 0 percentage points |
| $1,000 technology stock plus $1,000 equity fund with 20% technology | $1,200 / $2,000 = 60% technology |
| $1,000 mixed fund, 60% stocks with 20% technology within stocks | $120 technology, $600 confirmed equity |
| $1,000 technology stock plus $1,000 equity fund with no sector data | 50% technology, 50% unknown, 50% sector coverage |
| $1,000 fund without a verified asset split | $1,000 included in V as Unknown, no assumed equity |
| Handoff VOO sample, 2026-09-30, 39.6984% of whole fund in technology | $396.98 displayed per $1,000 |
| Handoff VXUS sample, 2026-07-31, 73.8741% named sectors and 98.94% stocks | About 74.7% sector coverage within equity. VXUS alone leaves about 7.6 percentage points of the blend unknown. |

</details>

<details>
<summary>Implementation and data contracts</summary>

### Application and access

| Area | Approved setup |
|---|---|
| App | Next.js 16 App Router, React 19, strict TypeScript 5.5+, Tailwind CSS 4, accessible HTML and comparison bars |
| Server | Node 24 Route Handlers on Vercel. Bound timeouts and concurrency. Cache enrichment and persist refresh progress. |
| Database | Supabase Postgres, private schema, SQL migrations, separate migration/runtime roles, pg 8 small transaction pool. Use unnamed parameterized queries and avoid session-dependent locks. |
| Logic | Zod 4 for validation. Separate deterministic decimal.js calculations and explanations. Lock patched dependencies. Test with Vitest and Playwright. |

- Use SnapTrade Build Test OAuth via snaptrade-typescript-sdk and jose. Request only `read` and `openid`. Verify the documented five-user limit for reviewer access. Manage connections in SnapTrade Personal and refresh on return.
- Use opaque Secure, HttpOnly, SameSite cookies. Bind expiring one-use state, PKCE and nonce to the session. Verify the ID token. Use issuer + subject for identity and scope queries by internal user ID. Email and client-supplied IDs never establish ownership.
- Keep secrets server-side and encrypt tokens with a versioned key. Refresh in a bounded transaction with a row lock and atomic rotation. Reauthorize after ambiguous failures. Exclude secrets from logs, browser data and snapshots.
- Disclose tab-local pre-login drafts in sessionStorage and clear on transfer or sign-out. Keep holdings and tokens server-side. Store signed-in drafts in Postgres.
- Disconnect revokes access and removes usable tokens. Keep saved analyses until deletion. Support deleting analyses and owned account data, subject to retention obligations.

### Data contracts

- Use internal UUIDs and opaque external IDs. Owned rows require `user_id`, `created_at` and `updated_at`. Dates use YYYY-MM-DD. Events use UTC / timestamptz.
- Use finite decimals and serialize as strings. USD and prices use numeric(24,8), quantities numeric(28,12), fractions numeric(18,10). Preserve imported precision. Fractions sum to 1 including unknowns. Display percentages on 0–100.
- Only drafts may omit properties. Use null for optional, inactive and unavailable fields. Give reasons for missing provider data. Snapshots carry `schema_version`.

| Entity | Fields and constraints |
|---|---|
| `users` | id, unique (oidc_issuer, oidc_subject), optional email and display_name |
| `sessions`, `oauth_attempts` | Session digest, expiry, signed-in user_id. Attempts may start anonymously and keep state, nonce, PKCE verifier, created_at, expiry and consumed_at server-side. |
| `oauth_connections` | id, encrypted token bundle, encryption_key_version, scopes, token_version, status, expires_at per provider, nullable revoked_at |
| `goal_drafts` | id, questionnaire_version, revision, goal_type, answers JSON per questionnaire above, unique selected_account_ids. Check revision on save. Selection belongs to this draft or snapshot. |
| `accounts` | id, oauth_connection_id, provider_account_id unique per user, name, currency, connection_status, fetched_at. Institution, type, provider_updated_at and provider_total nullable with reason. |
| `holding_snapshots` | id, account_id, fetch_batch_id, provider_position_key, row_kind including cash, instrument_kind, identifiers, currency, quantity, fetched_at, valuation_status. Nullable instrument_id, price, provider_market_value, usd_value and source_as_of with missing_reason. Only verified multipliers. |
| `valuation_detail` | holding_snapshot_id, method, currency, usd_value, price_as_of, provider_as_of, fetched_at, cash_equivalent_in_balance, valuation_status. Preserve skipped cash rows. Price may be null for supplied values. Keep unavailable dates null. FX rate, source and as-of remain unused in v1. |
| `instrument_classifications` | Verified instrument key, source, source_url, source_as_of, retrieved_at, taxonomy ID and version, asset_fractions, equity_sector_fractions and coverage_status. Share only as licensed. |
| `classification_overrides` | id, instrument_key, asset_fractions, optional equity_sector_fractions, taxonomy_id, revision. Reset deactivates or deletes only the override. |
| `model_versions` | Shared id, version, status (draft, accepted, retired), questionnaire_version, templates, rule_table, source_links, assumptions, benchmark_definition_version, created_at, nullable accepted_at. Published definitions are immutable. |
| `benchmark_snapshots` | id, definition_version, component IDs and weights, sector_weights including unknown, taxonomy_id, source_dates, retrieved_at, license_reference, coverage_status. Preserve incomplete status and retain only as permitted. |
| `analysis_results` | selection_status, comparison_status, nullable model_id, current and target fractions, signed differences, sorted rows, known_total_usd, coverage metrics, rule trace, calculation_version. Null unavailable percentages, targets and gaps. |
| `saved_analyses` | id, title, schema_version, analysis_date, saved_at, source_draft_id and revision, model_version_id, selected_account_snapshot, answer_snapshot, valued_holding_snapshot, effective_classifications, benchmark_snapshot, calculated_results, decision_trace, assumptions, coverage and warnings. |

Save immutable values or references to immutable versions, including actual reference weights, historical rules, effective overrides, calculation version, source timestamps and missing reasons. Reopening restores that state. Editing creates a new draft and saving creates a new snapshot. Starting a new goal creates a separate analysis.

</details>

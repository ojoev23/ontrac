# Ontrac milestones

**M1 is ready for review.** [Run it locally](../README.md).

[Specification](spec.md) · [Six decisions](decisions.md) · [Original build plan](https://chatgpt.com/space/page_2a4c8c571c54819183e45ed3a663ec50) · [Original specification](https://chatgpt.com/space/page_b864cea1d8248191b44ebb82e1fa0ec9)

| Milestone | What you review | Status |
|---|---|---|
| M0 | Project docs and six approved decisions | **Accepted** |
| M1 | Questionnaire and results preview | **Ready for review** |
| M2 | Allocation and comparison math | Pending |
| M3 | Live SnapTrade accounts and holdings | Pending |
| M4 | Sector coverage and corrections | Pending |
| M5 | Saved analyses | Pending |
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
- [ ] User reviews the questionnaire, labeled preview and visual direction. M2 waits for acceptance.

### M2. Allocation math

- [ ] Run all six profiles, both edits, tied limits and explanations. Check dates at each boundary and a day later, leap-day clamping, early use and withdrawals already started.
- [ ] Check missing, unsure and conflicting answers, no reserves, risks to essentials, separate expenses, pause order, incomplete data and zero balances.
- [ ] For the $10,000 fixture, verify 60/30/10 against 50/40/10. Expect +10, −10 and 0 points. Check order, ties and rounding.

### M3. Live SnapTrade

- [ ] Check Test OAuth, SDK, Supabase and test account capacity. Compare a real stock, fund and cash sample with the brokerage. Verify timestamps, currencies, instrument types, deduplication, missing USD values and reconciliation.
- [ ] Try account selection, cancellation, refresh, retry, stale and revoked connections, and disconnect. Answers should survive.
- [ ] Check callback, state, PKCE, nonce, verified identity, token encryption and rotation. Verify isolation with two users and keep credentials and private holdings out of evidence.

### M4. Sector coverage

- [ ] Verify a stock, diversified ETF and mixed fund against sources. Check unknown and ambiguous matches. Send only public identifiers.
- [ ] Check precise VTI/VXUS denominators, the 70/30 blend, unknown shares, dates, attribution, S0 and outage behavior. Run the [hand checks](spec.md#hand-checks).
- [ ] Correct a holding, refresh and reset. Document actual coverage gaps.

### M5. Saved analyses

- [ ] Save, edit, save again and reopen the first version after a refresh or correction. The original data and results should still be there.
- [ ] Test separate goals, ownership and deletion. Review asset mix before sectors and explanations. Check account changes and recovery without losing work.

### M6. Deployment

- [ ] Review SnapTrade requirements and US advice obligations with appropriate expertise before release. Check hosting eligibility and database availability.
- [ ] Deploy over HTTPS. Verify the registered callback, reviewer capacity within the Test app limit and the full flow in a fresh session.
- [ ] Repeat key calculations, account and privacy checks, saved history and recovery. Try mobile, desktop and keyboard use.
- [ ] Demo a goal from account connection to saved results. Show a change that moves the mix and one that leaves it unchanged. Review the URL, description, methodology and limitations. Submit only when directed.

</details>

At each review, share the result, how to open it, what passed, what is pending and what to try. Save a recoverable checkpoint before moving on.

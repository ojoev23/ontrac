# Six decisions for Ontrac

**Approved for v1 on December 21, 2026.** [Milestone status](milestones.md)

[Product specification](https://chatgpt.com/space/page_b864cea1d8248191b44ebb82e1fa0ec9) · [Build plan](https://chatgpt.com/space/page_2a4c8c571c54819183e45ed3a663ec50) · [Local specification](spec.md)

## 1. One reference mix per goal

Take the lowest stock limit from timing, willingness and capacity. This lets users see what drove the result. Use the earliest spending date for a house or savings goal.

Ontrac chose the cutoffs. Less time means less room to absorb a loss. Retirement gets separate bands because regular withdrawals can continue for years. No reserve lowers the limit because the money may be needed in an emergency. The published table supplies the weights. [Rules](spec.md#pick-the-reference-mix) · [Fidelity weights, p. 15](https://www.fidelity.com/bin-public/060_Guidance_Pages/documents/IRE_METHODOLOGY_FI.pdf#page=15) · [SEC allocation basics](https://www.investor.gov/introduction-investing/getting-started/asset-allocation) · [Short-term goals](https://www.fidelity.com/learning-center/smart-money/first-investment-guide) · [Risk and time](https://www.fidelity.com/learning-center/personal-finance/risk-tolerance-time-horizon) · [Retirement withdrawals](https://workplace.vanguard.com/insights-and-research/perspective/how-target-date-funds-support-retirement-income.html)

## 2. Pause when answers need attention

Ask for missing information, confirm conflicting risk answers and pause when essentials are at risk or retirement savings cover a separate expense. Each pause offers a next step. [SEC questionnaire limitations](https://www.investor.gov/introduction-investing/general-resources/news-alerts/alerts-bulletins/investor-bulletins-45)

## 3. Keep the questionnaire short

Ask directly when money is needed. Show questions for the chosen goal. Contributions and house amounts are optional because they do not change the mix. A positive amount defines a custom savings goal. [Questionnaire](spec.md#questionnaire) · [Vanguard research example](https://investor.vanguard.com/tools-calculators/investor-questionnaire)

## 4. Show gaps and allow corrections

Keep unknown holdings visible so users can see how much is missing. Low coverage can change the result. Missing values and unsupported holdings block a reliable comparison. Use the greater of $1 or 0.1% for reconciliation to allow for rounding and account size. [Portfolio rules](spec.md#incomplete-portfolio-data) · [SnapTrade positions](https://docs.snaptrade.com/reference/Account%20Information/AccountInformation_getAllAccountPositions)

## 5. Use SnapTrade and TickerInside

Target **$0 for the demo**. SnapTrade Test OAuth supplies account data. TickerInside supplies current sector figures with attribution. The 70% VTI / 30% VXUS blend follows the stock mix’s geographic split. Cache for 24 hours to limit repeat requests and flag data older than 90 days so users see stale coverage. M3 checks live holdings, M4 checks sectors and M6 checks reviewer access. [Test OAuth](https://docs.snaptrade.com/docs/oauth-apps) · [SnapTrade billing](https://docs.snaptrade.com/docs/billing) · [TickerInside API](https://tickerinside.com/api/) · [Terms](https://tickerinside.com/legal/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

## 6. Build one app

Use Next.js, React and TypeScript on Vercel, with Supabase Postgres for storage. Keep data access on the server and allocation math in a module that can be tested on its own. [Next.js](https://nextjs.org/docs/app/getting-started/installation) · [Vercel Node 24](https://vercel.com/changelog/node-js-24-lts-is-now-generally-available-for-builds-and-functions) · [Supabase connections](https://supabase.com/docs/guides/database/connecting-to-postgres)

## M5 privacy revision · December 25, 2026

The user chose a fresh start and automatic refresh on open. [Migration 004](../db/migrations/004_privacy.sql) removes historical analyses and draft comparisons. Keep active answers and user corrections. Saved goals retain inputs. Opening a goal requests current data, so results can change.

The [developer terms](https://snaptrade.com/developer-terms-of-use) restrict storing market data. Keep comparisons in memory. Record explicit [end-user consent](https://snaptrade.com/terms-and-conditions) after verified sign-in. Follow the [OAuth revocation flow](https://docs.snaptrade.com/docs/oauth-apps) before account deletion. Review consent evidence retention and backup expiry before release.

<details>
<summary>Supporting sources and tradeoffs</summary>

- [Research guide](https://chatgpt.com/space/page_e601588fc4dc8191867f27e625ba59b3) · [SnapTrade Personal](https://snaptrade.com/personal) · [Sandbox constraints](https://docs.snaptrade.com/docs/sandbox) · [Demo application](https://careers.snaptrade.com/product-engineer)
- EODHD needs separate display rights. SEC filings need extra processing. [EODHD](https://eodhd.com/help/commercial) · [SEC N-PORT](https://www.sec.gov/data-research/sec-markets-data/form-n-port-data-sets)
- [Sector methodology](https://tickerinside.com/how-the-numbers-are-produced/#sectors) · [VTI](https://tickerinside.com/etf/vti/) · [VXUS](https://tickerinside.com/api/v1/fund/vxus.json) · [VOO](https://tickerinside.com/api/v1/fund/voo.json) · [Apple](https://tickerinside.com/stock/aapl/) · [SoFi](https://tickerinside.com/api/v1/sec/sofi.json)
- Use free services within their terms. Paid subscriptions and deployment require approval. [Vercel Hobby](https://vercel.com/docs/plans/hobby) · [Supabase pricing](https://supabase.com/pricing) · [Zod](https://zod.dev/)

</details>

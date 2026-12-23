# Ontrac

**M3** · Read-only SnapTrade account selection and portfolio comparison

## Run locally

Use Node 24. If you manage Node with nvm, run `nvm install` and `nvm use` here first.

[Set up SnapTrade Test OAuth and Supabase](docs/snaptrade-setup.md) for connected accounts.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). With no configuration, localhost shows the labeled M2 test portfolio.

## Try it

1. Finish Review and choose **Continue to accounts → Connect SnapTrade**. Cancel once, then connect. Check that your answers survived.
2. Compare one account, then two. Open **Account totals and holdings** to check cash, holdings, and reported totals.
3. Try **Refresh accounts**, then **Disconnect SnapTrade**. Your answers stay in Ontrac for reconnecting.

## Checks

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

[Milestones](docs/milestones.md) · [Specification](docs/spec.md)

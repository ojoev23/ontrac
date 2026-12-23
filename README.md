# Ontrac

**M2** · Reference allocation and comparison with test holdings

## Run locally

Use Node 24. If you manage Node with nvm, run `nvm install` and `nvm use` here first.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). No accounts or API keys are needed for the preview.

## Try it

1. Choose **House down payment** seven years away with no earlier spending. Select moderate swings, manageable losses, enough emergency savings, and dependable support. Expect **50/40/10** stocks, bonds, and cash.
2. Go back to Review and edit the purchase date to two years away. Expect **0/0/100**. Change only the monthly contribution and check that the mix stays the same.
3. Change your risk preference to **Unsure**. Continue to Review and choose **Preview holdings**. Check that the current mix is still visible and the reference is withheld.

## Checks

```sh
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

[Milestones](docs/milestones.md) · [Specification](docs/spec.md)

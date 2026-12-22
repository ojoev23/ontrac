# Ontrac

**M1** · Questionnaire and results preview

## Run locally

Use Node 24. If you manage Node with nvm, run `nvm install` and `nvm use` here first.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). No accounts or API keys are needed for the preview.

## Try it

1. Choose **Retirement**, **House down payment** or **Custom savings amount**. Try to continue with a missing answer.
2. Go **Back** from Risk and check that your timing answers are still there. Refresh the same tab.
3. Use **Edit** on Review, then open **Preview results**. The preview uses labeled test data.
4. On the Risk step, say that a loss could make it hard to pay essentials. Review then offers a holdings-only preview.

## Checks

```sh
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e
```

[Milestones](docs/milestones.md) · [Specification](docs/spec.md)

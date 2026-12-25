import { expect, test } from "@playwright/test";
import { compareAssets } from "../app/asset-comparison";
import { restoreDraft } from "../app/questionnaire-model";
import { corrected, sectorComparison, single, splitHolding, type Correction } from "../app/exposure";
import type { AccountView, PortfolioView, SessionView } from "../app/snaptrade-contract";

test("select accounts, retry a failed fetch, and disconnect without losing the draft", async ({ page }) => {
  const draft = structuredClone(restoreDraft());
  draft.step = "preview";
  Object.assign(draft.answers, {
    goal_type: "retirement", goal_name: "My M3 goal", withdrawal_started: true, separate_expense: "no",
    willingness: "moderate", loss_capacity: "manageable", reserve: "enough", forced_sale_risk: "no",
  });
  const saved = { id: "fixture-draft", revision: 1, draft, selectedAccountIds: [] as string[] };
  let session: SessionView = { status: "connected", draft: saved };
  const accounts: AccountView[] = [
    { id: "main", name: "Main brokerage", institution: "Test institution", type: "Individual", currency: "USD", connection: "active", updatedAt: null },
    { id: "second", name: "Second brokerage", institution: "Test institution", type: "Individual", currency: "USD", connection: "active", updatedAt: null },
  ];
  let failOnce = true;
  let correction: Correction | null = null;

  await page.route("**/api/snaptrade", async (route) => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: session });
    const action = request.postDataJSON();
    if (action.action === "accounts") return route.fulfill({ json: { accounts } });
    if (action.action === "disconnect") {
      session = { status: "reauthorize", draft: saved };
      return route.fulfill({ json: session });
    }
    if (action.action === "save") {
      saved.draft = action.draft;
      saved.revision++;
      return route.fulfill({ json: { draft: saved } });
    }
    if (action.action !== "compare") throw new Error("Unexpected action");
    if (failOnce) {
      failOnce = false;
      return route.fulfill({ status: 502, json: { error: "SnapTrade could not load the data. Try refreshing in a moment." } });
    }
    const chosen = accounts.filter((account) => action.accountIds.includes(account.id));
    if (action.change) correction = action.change.correction;
    const classification = correction ? corrected(correction) : { assets: single("unknown"), whole: {} };
    const selected = chosen.map((account) => ({
      id: account.id, asset: account.id === "main" ? "unknown" as const : "cash" as const,
      usdValue: account.id === "main" ? "200" : "80",
    }));
    const result: PortfolioView = {
      correctionsAvailable: true,
      exposure: { ...sectorComparison(chosen.some(a => a.id === "main") ? [{ usdValue: "200", classification }] : [], null),
        portfolio: [], benchmark: [] },
      comparison: compareAssets(selected.flatMap(item => item.id === "main" ? splitHolding(item, classification.assets) : [item]),
        { stocks: 50, bonds: 40, cash: 10, usStocks: 35, nonUsStocks: 15 }),
      accounts: chosen.map((account, i) => ({
        id: account.id, name: account.name, reportedUsd: selected[i].usdValue,
        holdingsUsd: account.id === "main" ? "200" : "0", cashUsd: account.id === "main" ? "0" : "80",
        calculatedUsd: selected[i].usdValue, cashComplete: true,
        positionsAsOf: null, balancesAsOf: null, outOfBalance: false,
        positions: account.id === "main"
          ? [{ label: "TEST", kind: "etf", method: "shares_times_price", usdValue: "200", reason: null,
            classification: { key: "a".repeat(64), assets: classification.assets, correction, reason: null,
              source: { ticker: "TEST", url: "https://tickerinside.com/", asOf: null, fetched: null, cached: false, stale: true, issue: null } } }]
          : [{ label: "USD cash", kind: "cash", method: "cash", usdValue: "80", reason: null }],
      })),
      fetchedAt: "2026-12-22T15:00:00Z",
      draft: { ...saved, selectedAccountIds: action.accountIds },
    };
    return route.fulfill({ json: result });
  });

  await page.goto("/");
  await page.getByRole("checkbox", { name: /Main brokerage/ }).check();
  await page.getByRole("checkbox", { name: /Second brokerage/ }).check();
  const compare = page.getByRole("button", { name: "Compare selected accounts" });
  await compare.click();
  await expect(page.getByRole("alert").filter({ hasText: "SnapTrade could not load the data" })).toBeVisible();
  await compare.click();
  await expect(page.getByText("$280", { exact: false }).first()).toBeVisible();
  await page.getByText("Main brokerage · $200 known USD").click();
  await expect(page.getByText(/TEST · \$200/)).toBeVisible();
  await expect(page.getByRole("row", { name: /Unknown.*71.43%/ })).toBeVisible();
  await page.getByRole("button", { name: "Correct TEST" }).click();
  await page.getByLabel("Stocks %").fill("60");
  await page.getByLabel("Bonds %").fill("40");
  await page.getByText("Sector percentages of the stock portion").click();
  await page.getByLabel("Technology %").fill("20");
  await page.getByRole("button", { name: "Apply correction" }).click();
  await expect(page.getByText("User-entered")).toBeVisible();
  await expect(page.getByRole("row", { name: /Technology.*\$24.*20%/ })).toBeVisible();
  await page.getByRole("button", { name: "Reset to imported" }).click();
  await expect(page.getByText("Imported classification restored.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Unknown.*71.43%/ })).toBeVisible();
  await page.getByRole("checkbox", { name: /Main brokerage/ }).uncheck();
  await expect(page.getByRole("table", { name: "Selected account asset mix" })).toHaveCount(0);
  await compare.click();
  await expect(page.getByText("$80", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Disconnect SnapTrade" }).click();
  await expect(page.getByRole("button", { name: "Reconnect SnapTrade" })).toBeVisible();
  await page.getByRole("button", { name: "Back to review" }).click();
  await expect(page.getByText("My M3 goal", { exact: true })).toBeVisible();
});

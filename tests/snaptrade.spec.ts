import { expect, test } from "@playwright/test";
import { compareAssets, type ValuedHolding } from "../app/asset-comparison";
import { restoreDraft } from "../app/questionnaire-model";
import { corrected, sectorComparison, single, splitHolding, type Correction } from "../app/exposure";
import { selectAllocation } from "../app/allocation";
import type { AccountView, PortfolioView, SavedSummary, SessionView } from "../app/snaptrade-contract";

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
    if (action.action === "connect") {
      expect(action.accepted).toBe(true);
      expect(action.termsVersion).toBe("2025-01-08");
      return route.fulfill({ json: { url: "/?snaptrade=denied" } });
    }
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
    const selected = chosen.map((account): ValuedHolding & { usdValue: string } => ({
      id: account.id, asset: account.id === "main" ? "unknown" as const : "cash" as const,
      usdValue: account.id === "main" ? "200" : "80",
    }));
    const result: PortfolioView = {
      correctionsAvailable: true,
      exposure: { ...sectorComparison(chosen.some(a => a.id === "main") ? [{ usdValue: "200", classification }] : [], null),
        portfolio: [], benchmark: [] },
      comparison: compareAssets(selected.flatMap<ValuedHolding>(item => item.id === "main" ? splitHolding(item, classification.assets) : [item]),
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
  const technology = page.getByRole("row", { name: /^Technology/ });
  await expect(technology.getByRole("cell").nth(0)).toHaveText(/20%\s*\$24/);
  await expect(technology.getByRole("cell").nth(1)).toHaveText("—");
  await page.getByRole("button", { name: "Reset to imported" }).click();
  await expect(page.getByText("Imported classification restored.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Unknown.*71.43%/ })).toBeVisible();
  await page.getByRole("checkbox", { name: /Main brokerage/ }).uncheck();
  await expect(page.getByRole("table", { name: "Selected account asset mix" })).toHaveCount(0);
  await compare.click();
  await expect(page.getByText("$80", { exact: false }).first()).toBeVisible();
  await page.getByRole("button", { name: "Disconnect SnapTrade" }).click();
  await expect(page.getByRole("heading", { name: "Reconnect SnapTrade" })).toBeVisible();
  const agree = page.getByRole("button", { name: "Agree and Continue" });
  await expect(agree).toBeDisabled();
  await page.getByRole("checkbox", { name: /I agree to the SnapTrade/ }).check();
  await expect(agree).toBeEnabled();
  await agree.click();
  await expect(page.getByText("SnapTrade access was canceled. Your answers are still here.")).toBeVisible();
  await expect(agree).toBeDisabled();
  await page.getByRole("button", { name: "Back to review" }).click();
  await expect(page.getByText("My M3 goal", { exact: true })).toBeVisible();
});

test("save, reopen and edit a copy, then start a blank goal", async ({ page }) => {
  const draft = structuredClone(restoreDraft());
  draft.step = "preview";
  Object.assign(draft.answers, {
    goal_type: "retirement", goal_name: "My plan", withdrawal_started: true, separate_expense: "no",
    willingness: "moderate", loss_capacity: "manageable", reserve: "enough", forced_sale_risk: "no",
  });
  const reference = selectAllocation(draft.answers, "2026-12-19");
  if (reference.status !== "selected") throw Error("Invalid fixture");
  let current = { id: "draft-before", draft, revision: 1, selectedAccountIds: ["brokerage"] };
  const account: AccountView = {
    id: "brokerage", name: "Test brokerage", institution: "Test", type: "Individual",
    currency: "USD", connection: "active", updatedAt: null,
  };
  const portfolio = {
    comparison: compareAssets([{ id: "stock", asset: "stocks", usdValue: "12200" }], reference.weights),
    exposure: { ...sectorComparison([{ usdValue: "12200", classification: { assets: single("stocks"), whole: { technology: "0.425" } } }], {
      vti: { assets: single("stocks"), whole: { technology: "0.3" } },
      vxus: { assets: single("stocks"), whole: { technology: "0.3" } },
    }), portfolio: [], benchmark: ["VTI", "VXUS"].map(ticker => ({
      ticker, url: "https://tickerinside.com/etf/" + ticker.toLowerCase() + "/",
      asOf: "2026-12-19", fetched: null, cached: false, stale: false, issue: null,
    })) },
    accounts: [], fetchedAt: "2026-12-19T12:00:00Z", correctionsAvailable: true,
  };
  let saved: SavedSummary | null = null;
  let compareCalls = 0;
  let opens = 0;
  await page.route("**/api/snaptrade", async route => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({ json: { status: "connected", draft: current } });
    const input = req.postDataJSON();
    switch (input.action) {
      case "accounts": return route.fulfill({ json: { accounts: [account] } });
      case "compare":
        compareCalls += 1;
        current = { ...current, revision: current.revision + 1 };
        return route.fulfill({ json: { ...portfolio, reference, draft: current } });
      case "save-goal":
        expect(input.title).toBe("December copy");
        expect(input.revision).toBe(current.revision);
        saved = { id: "goal", title: input.title, savedAt: "2026-12-19T12:01:00Z" };
        return route.fulfill({ json: saved });
      case "list-goals": return route.fulfill({ json: { items: saved ? [saved] : [], next: null } });
      case "open-goal": {
        expect(input.id).toBe(saved?.id);
        expect(input.analysisDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        opens++;
        if (opens === 1) return route.fulfill({ status: 502, json: { error: "Provider temporarily offline" } });
        return route.fulfill({ json: { answers: draft.answers, reference, portfolio } });
      }
      case "new-draft":
        current = {
          id: input.from ? "draft-fork" : "draft-new", revision: 1,
          draft: input.from ? { ...draft, step: "review" } : restoreDraft(),
          selectedAccountIds: input.from ? ["brokerage"] : [],
        };
        return route.fulfill({ json: { draft: current } });
      default: throw Error("Unexpected action " + input.action);
    }
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Compare selected accounts" }).click();
  async function checkAmounts(scope: import("@playwright/test").Locator) {
    const stock = scope.getByRole("table", { name: "Selected account asset mix" }).getByRole("row", { name: /^Stocks/ });
    await expect(stock.getByRole("cell").nth(0)).toHaveText(/100%\s*\$12,200/);
    await expect(stock.getByRole("cell").nth(1)).toHaveText(/50%\s*\$6,100/);
    const technology = scope.getByRole("row", { name: /^Technology/ });
    await expect(technology.getByRole("rowheader")).toHaveText("Technology");
    await expect(technology.getByRole("cell").nth(0)).toHaveText(/42.5%\s*\$5,185/);
    await expect(technology.getByRole("cell").nth(1)).toHaveText(/30%\s*\$3,660/);
    const assetGap = stock.getByText("+50", { exact: true });
    const sectorGap = technology.getByText("+12.5", { exact: true });
    const negative = scope.getByRole("row", { name: /^Bonds/ }).getByText("−40", { exact: true });
    await expect(assetGap).toHaveAttribute("data-direction", "positive");
    await expect(sectorGap).toHaveAttribute("data-direction", "positive");
    await expect(negative).toHaveAttribute("data-direction", "negative");
    expect(await assetGap.evaluate(el => getComputedStyle(el).backgroundColor))
      .toBe(await sectorGap.evaluate(el => getComputedStyle(el).backgroundColor));
    expect(await negative.evaluate(el => getComputedStyle(el).backgroundColor))
      .not.toBe(await assetGap.evaluate(el => getComputedStyle(el).backgroundColor));
    const colors = await technology.getByRole("cell").evaluateAll(cells =>
      cells.slice(0, 2).map(cell => getComputedStyle(cell).backgroundColor));
    expect(colors[0]).not.toEqual(colors[1]);
  }
  await checkAmounts(page.getByRole("main"));
  await page.getByLabel("Saved goal name").fill("December copy");
  await page.getByRole("button", { name: "Save goal", exact: true }).click();
  await expect(page.getByText("Saved “December copy”", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Saved goals", exact: true }).click();
  const goalList = page.getByRole("region", { name: "Saved goals" });
  await expect(goalList.getByRole("heading", { name: "Saved goals" })).toHaveCSS("font-family", /Instrument Serif/);
  const goalListContent = goalList.locator(".panel-content");
  await expect(goalListContent).toHaveCSS("padding-left", "31px");
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 360, height: 760 });
  await expect(goalListContent).toHaveCSS("padding-left", "15px");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.setViewportSize(desktop);
  await page.getByRole("button", { name: "December copy", exact: true }).click();
  await expect(page.getByRole("heading", { name: "December copy" })).toBeVisible();
  await expect(page.getByRole("region", { name: "December copy" }).getByRole("alert")).toHaveText("Provider temporarily offline");
  await expect(page.getByRole("table")).toHaveCount(0);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect.poll(() => page.getByRole("heading", { level: 2 }).allTextContents()).toEqual([
    "Asset mix", "Stock sectors", "Why this reference?", "Account totals and holdings",
  ]);
  await expect(page.getByRole("region", { name: "December copy" })
    .getByText("Calculated Dec 19, 2026", { exact: false })).toBeVisible();
  await page.setViewportSize({ width: 360, height: 760 });
  await checkAmounts(page.getByRole("region", { name: "December copy" }));
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  expect(compareCalls).toBe(1);
  expect(opens).toBe(2);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toMatch(/12200|brokerage|portfolio|holdings/);
  await page.getByRole("button", { name: "Edit a copy" }).click();
  await expect(page.getByRole("heading", { name: "Review your answers" })).toBeVisible();
  await expect(page.getByText("My plan", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Start a new goal" }).click();
  await expect(page.getByRole("heading", { name: "Start with your goal" })).toBeVisible();
  await page.getByRole("button", { name: "Saved goals", exact: true }).click();
  await expect(page.getByRole("button", { name: "December copy", exact: true })).toBeVisible();
});

test("deletion requires confirmation and lets the user retry a failed revocation", async ({ page }) => {
  let deleted = false;
  let attempts = 0;
  const draft = restoreDraft();
  draft.answers.goal_name = "Private";
  await page.route("**/api/snaptrade", async route => {
    const req = route.request();
    if (req.method() === "GET") return route.fulfill({ json: deleted ? { status: "disconnected", draft: null }
      : { status: "reauthorize", draft: { id: "my-draft", draft, revision: 1, selectedAccountIds: [] } } });
    expect(req.postDataJSON()).toEqual({ action: "delete-account", draftId: "my-draft", confirm: true });
    if (++attempts === 1) return route.fulfill({ status: 503, json: { error: "Could not revoke. Retry." } });
    deleted = true;
    return route.fulfill({ json: { status: "disconnected" } });
  });
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto("/");
  await page.getByRole("button", { name: "Account settings" }).click();
  const remove = page.getByRole("button", { name: "Delete account and all data" });
  await expect(remove).toBeDisabled();
  await page.getByRole("checkbox", { name: /cannot be undone/ }).check();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Account settings" }).click();
  await expect(remove).toBeDisabled();
  await page.getByRole("checkbox", { name: /cannot be undone/ }).check();
  await remove.click();
  await expect(page.getByRole("dialog").getByRole("alert")).toHaveText("Could not revoke. Retry.");
  await remove.click();
  await expect(page.getByRole("button", { name: "Account settings" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Start with your goal" })).toBeVisible();
  expect(await page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain("Private");
  expect(attempts).toBe(2);
});

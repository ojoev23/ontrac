import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const year = new Date().getFullYear() + 2;
const target = year + "-06-15";
const earlier = year + "-04-12";

function next(page: Page) {
  return page.getByRole("button", { name: "Continue" }).click();
}

async function expectMixRow(row: Locator, current: string, reference: string, gap: string) {
  const cells = row.getByRole("cell");
  await expect(cells.nth(0).getByText(current, { exact: true })).toBeVisible();
  await expect(cells.nth(1).getByText(reference, { exact: true })).toBeVisible();
  await expect(cells.nth(2).getByText(gap, { exact: true })).toHaveAttribute(
    "data-direction", gap.startsWith("+") ? "positive" : gap.startsWith("−") ? "negative" : "zero",
  );
}

function choose(page: Page, group: string | RegExp, value: string | RegExp) {
  return page.getByRole("group", { name: group }).getByRole("radio", { name: value }).check();
}

async function baselineRisk(page: Page, loss = "I could keep my plans") {
  await choose(page, /If your investments fell substantially/, loss);
  await choose(page, /How much emergency money/, "Enough for my circumstances");
  await choose(page, /Could a drop in income/, "No, I have dependable support");
}

test("house answers survive Back, editing, and refresh; early use sets the reference", async ({ page }) => {
  await page.goto("/");
  await next(page);
  await expect(page.getByText("Choose a goal.")).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Retirement/ })).toBeFocused();

  await choose(page, /What are you investing for/, /^House down payment/);
  await page.getByLabel(/Name this goal/).fill("First home");
  await page.getByLabel(/How much do you expect to add/).fill("0");
  await page.getByLabel(/How much do you want for the down payment/).fill("12.345");
  await next(page);
  await expect(page.getByText("Enter a USD amount with up to two decimal places.")).toBeVisible();
  await page.getByLabel(/How much do you want for the down payment/).clear();
  await next(page);
  await page.getByLabel("When do you plan to buy?").fill("2000-01-01");
  await choose(page, /Will you need any of this money sooner/, "Yes");
  await page.getByLabel("When will you first need it?").fill(earlier);
  await next(page);
  await expect(page.getByText("Choose a date after today.")).toBeVisible();
  await page.getByLabel("When do you plan to buy?").fill(target);
  await page.getByLabel("When will you first need it?").fill(target);
  await next(page);
  await expect(page.getByText("Choose a date before your goal date.")).toBeVisible();
  await page.getByLabel("When will you first need it?").fill(earlier);
  await next(page);
  await choose(page, /How much risk/, "Accept moderate swings");

  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByLabel("When will you first need it?")).toHaveValue(earlier);
  await next(page);
  await expect(page.getByRole("radio", { name: "Accept moderate swings" })).toBeChecked();
  await baselineRisk(page);
  await next(page);

  const review = page.getByRole("heading", { name: "Review your answers" });
  await expect(review).toBeVisible();
  await expect(page.getByText("Apr 12, " + year)).toBeVisible();
  await expect(page.getByText("$0", { exact: true })).toBeVisible();
  await expect(page.getByText("Not provided", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit goal" }).click();
  await page.getByLabel(/Name this goal/).fill("Home deposit");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.reload();
  await expect(review).toBeVisible();
  await expect(page.getByText("Home deposit", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Preview results" }).click();
  await expect(page.getByText("Test data", { exact: true })).toBeVisible();
  await expectMixRow(page.getByRole("table", { name: "Sample asset mix" }).getByRole("row", { name: /^Stocks/ }), "60%", "0%", "+60");
  await expect(page.getByText(/Your earlier spending date is Apr 12/)).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Results preview" })).toBeVisible();
  await page.getByRole("button", { name: "Back to review" }).click();
  await expect(review).toBeVisible();
});

test("retirement validates the high-risk response and offers a holdings-only view", async ({ page }) => {
  await page.goto("/");
  await choose(page, /What are you investing for/, /^Retirement/);
  await next(page);
  await choose(page, /When will you start taking regular income/, "Choose a date");
  await page.getByLabel("First regular withdrawal date").fill(target);
  await choose(page, /Will you also use this same money/, "Yes");
  await next(page);
  await choose(page, /How much risk/, /Accept large swings/);
  const scenario = /If \$10,000 fell to \$8,000/;
  await choose(page, scenario, "No");
  await baselineRisk(page);
  await next(page);
  await expect(page.getByText("Confirm large swings or choose a different risk preference.")).toBeVisible();
  await choose(page, scenario, "Unsure");
  await next(page);
  await expect(page.getByRole("button", { name: "Preview holdings" })).toBeVisible();
  await page.getByRole("button", { name: "Edit risk" }).click();
  await page.getByRole("checkbox", { name: /I understand the example/ }).check();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Use a separate goal" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Preview results" })).toHaveCount(0);

  await page.getByRole("button", { name: "Return to timing" }).click();
  await choose(page, /When will you start taking regular income/, "Already started");
  await expect(page.getByLabel("First regular withdrawal date")).toHaveCount(0);
  await choose(page, /Will you also use this same money/, "No");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Edit risk" }).click();
  await choose(page, /How much risk/, "Accept small swings");
  await expect(page.getByRole("group", { name: scenario })).toHaveCount(0);
  await choose(page, /How much risk/, /Accept large swings/);
  await expect(page.getByRole("group", { name: scenario }).getByRole("radio", { checked: true })).toHaveCount(0);
  await choose(page, scenario, "Yes");
  await choose(page, /If your investments fell substantially/, "I could struggle to pay essentials");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("heading", { name: "Essential expenses come first" })).toBeVisible();
  await page.getByRole("button", { name: "Preview holdings" }).click();
  await expect(page.getByRole("columnheader", { name: "Current" })).toHaveCount(1);
  await expect(page.getByRole("columnheader", { name: "Reference" })).toHaveCount(0);
});

test("custom savings requires a positive target and confirms before clearing branch answers", async ({ page }) => {
  await page.goto("/");
  await choose(page, /What are you investing for/, /^Custom savings amount/);
  await page.getByLabel(/Name this goal/).fill("My plan");
  await next(page);
  await expect(page.getByText("Enter a savings amount.")).toBeVisible();
  await page.getByLabel("How much do you want to save?").fill("0.00");
  await next(page);
  await expect(page.getByText("Enter an amount greater than $0.")).toBeVisible();
  await page.getByLabel("How much do you want to save?").fill("8000.25");
  await next(page);
  await page.getByLabel("When do you want the money available?").fill(target);
  await choose(page, /Will you need any of this money sooner/, "No");
  await next(page);
  await choose(page, /How much risk/, "Accept small swings");
  await baselineRisk(page);
  await next(page);
  await expect(page.getByText("$8,000.25")).toBeVisible();

  await page.getByRole("button", { name: "Edit goal" }).click();
  await page.getByRole("radio", { name: /^House down payment/ }).click();
  const dialog = page.getByRole("dialog", { name: "Change your goal?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Keep current goal" }).click();
  await expect(page.getByLabel("How much do you want to save?")).toHaveValue("8000.25");
  await page.getByRole("radio", { name: /^House down payment/ }).click();
  await dialog.getByRole("button", { name: "Change goal", exact: true }).click();
  await expect(page.getByLabel(/Name this goal/)).toHaveValue("My plan");
  await expect(page.getByLabel(/How much do you want for the down payment/)).toHaveValue("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Enter a date for your goal.")).toBeVisible();
  await page.getByRole("button", { name: "Complete answers" }).click();
  await expect(page.getByLabel("When do you plan to buy?")).toHaveValue("");
});

test("Unsure answers can reach Review and the holdings-only preview", async ({ page }) => {
  await page.goto("/");
  await choose(page, /What are you investing for/, /^House down payment/);
  await next(page);
  await page.getByLabel("When do you plan to buy?").fill(target);
  await choose(page, /Will you need any of this money sooner/, "Unsure");
  await expect(page.getByLabel("When will you first need it?")).toHaveCount(0);
  await next(page);
  await choose(page, /How much risk/, "Unsure");
  await choose(page, /If your investments fell substantially/, "Unsure");
  await choose(page, /How much emergency money/, "Unsure");
  await choose(page, /Could a drop in income/, "Unsure");
  await next(page);
  await expect(page.getByRole("heading", { name: "You can keep going" })).toBeVisible();
  await page.getByRole("button", { name: "Preview holdings" }).click();
  await expect(page.getByRole("table", { name: "Sample asset mix" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Reference" })).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Reference unavailable" })).toBeVisible();
  await page.getByRole("button", { name: "Back to review" }).click();
  await page.getByRole("button", { name: "Edit risk" }).click();
  await expect(page.getByRole("group", { name: /How much risk/ })
    .getByRole("radio", { name: "Unsure" })).toBeChecked();
});

test("editing a house date reranks the comparison and contributions leave it unchanged", async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 11, 19, 12));
  await page.goto("/");
  await choose(page, /What are you investing for/, /^House down payment/);
  await next(page);
  await page.getByLabel("When do you plan to buy?").fill("2033-12-19");
  await choose(page, /Will you need any of this money sooner/, "No");
  await next(page);
  await choose(page, /How much risk/, "Accept moderate swings");
  await baselineRisk(page);
  await next(page);
  await page.getByRole("button", { name: "Preview results" }).click();

  const table = page.getByRole("table", { name: "Sample asset mix" });
  const stocks = table.getByRole("row", { name: /^Stocks/ });
  const cash = table.getByRole("row", { name: /^Cash/ });
  await expectMixRow(stocks, "60%", "50%", "+10");
  await expectMixRow(table.getByRole("row", { name: /^Bonds/ }), "30%", "40%", "−10");
  await expectMixRow(cash, "10%", "10%", "0");
  await expect(page.getByText("Sets the mix", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "Back to review" }).click();
  await page.getByRole("button", { name: "Edit timing" }).click();
  await page.getByLabel("When do you plan to buy?").fill("2028-12-19");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Preview results" }).click();
  await expect(table.getByRole("row").nth(1)).toContainText("Cash / short-term");
  await expectMixRow(cash, "10%", "100%", "−90");
  await expectMixRow(stocks, "60%", "0%", "+60");
  await expect(page.getByText("Sets the mix", { exact: true })).toHaveCount(1);
  const before = await table.innerText();
  await page.getByRole("button", { name: "Back to review" }).click();
  await page.getByRole("button", { name: "Edit goal" }).click();
  await page.getByLabel(/How much do you expect to add/).fill("250");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.getByRole("button", { name: "Preview results" }).click();
  await expect(table).toHaveText(before.replace(/\s+/g, " ").trim(), { useInnerText: true });
});

test("mobile layout and keyboard flow pass an automated accessibility check", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await page.goto("/");
  await expect(page.getByRole("radio", { name: /^Retirement/ })).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("radio", { name: /^Retirement/ })).toBeFocused();
  await page.keyboard.press("Space");
  await next(page);
  await expect(page.getByRole("heading", { name: "Set your timeline" })).toBeFocused();
  await choose(page, /When will you start taking regular income/, "Already started");
  await choose(page, /Will you also use this same money/, "No");
  await next(page);
  await choose(page, /How much risk/, "Preserve the balance");
  await baselineRisk(page);
  await next(page);
  await page.getByRole("button", { name: "Preview results" }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const sizes = await page.locator(".allocation-track").evaluateAll(tracks =>
    tracks.map(track => ({ x: track.getBoundingClientRect().x, width: track.getBoundingClientRect().width })));
  expect(sizes).toHaveLength(2);
  expect(sizes[0].width).toBeGreaterThan(0);
  expect(sizes[0]).toEqual(sizes[1]);
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations).toEqual([]);
});

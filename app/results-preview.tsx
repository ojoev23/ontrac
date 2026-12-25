import Decimal from "decimal.js";
import { useId } from "react";
import type { AllocationResult, SelectedAllocation } from "./allocation";
import { compareAssets, type Asset, type AssetComparison } from "./asset-comparison";
import { amountLabel, dateLabel, type QuestionStep } from "./questionnaire-model";
import { testHoldings } from "./test-holdings";
import type { AccountTotals, PortfolioResults, SavedView } from "./snaptrade-contract";
import { PositionClassification, SectorPanel, type EditClassification } from "./sector-panel";

const assetLabels: Record<Asset, string> = {
  stocks: "Stocks",
  bonds: "Bonds",
  cash: "Cash / short-term",
  other: "Other",
  unknown: "Unknown",
};

const factorLabels = {
  timeline: "Timing",
  willingness: "Risk preference",
  capacity: "Ability to absorb a loss",
};

function displayedNumber(value: string) {
  return new Decimal(value).toDecimalPlaces(2);
}

function signedGap(value: string | null) {
  if (value === null) return "—";
  const rounded = displayedNumber(value);
  if (rounded.isZero()) return "0";
  return (rounded.isNegative() ? "−" : "+") + rounded.abs().toFixed();
}

function displayUsd(value: string) {
  const amount = displayedNumber(value);
  return (amount.isNegative() ? "−" : "") + amountLabel(amount.abs().toFixed());
}

const unavailable: Record<Exclude<AssetComparison["status"], "ready" | "partial">, string> = {
  unsupported: "These holdings include positions the allocation check cannot compare.",
  unvalued: "Some holdings have no USD value. The total shown includes known values only.",
  needs_reconciliation: "The holdings total differs from the reported total. Review the values before comparing.",
  empty: "There’s no portfolio value to compare.",
};

function AssetMix({ comparison, hasReference, sample }: { comparison: AssetComparison; hasReference: boolean; sample: boolean }) {
  const heading = useId();
  const message = comparison.status === "ready" || comparison.status === "partial"
    ? null
    : unavailable[comparison.status];
  return (
    <section aria-labelledby={heading}>
      <div className="preview-heading">
        <div><h2 id={heading}>Asset mix</h2><p>{sample ? "Share of the sample portfolio" : "Share of the selected accounts"}</p></div>
        <p className="preview-total">{displayUsd(comparison.totalUsd)} <span>{sample ? "Sample total" : "Known USD total"}</span></p>
      </div>
      {message ? (
        <div className="review-note">
          <p>{message}</p>
          {comparison.status === "needs_reconciliation" && comparison.reportedTotalUsd !== null
            && <p>Reported total: {displayUsd(comparison.reportedTotalUsd)}</p>}
        </div>
      ) : (
        <>
          {comparison.coveragePercent !== "100" && (
            <p className="field-hint">{displayedNumber(comparison.coveragePercent ?? "0").toFixed()}% classified. Unknown holdings can affect differences.</p>
          )}
          <table className="comparison">
            <caption className="sr-only">{sample ? "Sample asset mix" : "Selected account asset mix"}</caption>
            <thead>
              <tr>
                <th scope="col">Category</th>
                <th scope="col">Current</th>
                {hasReference && <th scope="col">Reference</th>}
                {hasReference && <th scope="col">Gap (pp)</th>}
              </tr>
            </thead>
            <tbody>
              {comparison.rows.map((row) => {
                const current = displayedNumber(row.currentPercent).toFixed();
                return (
                  <tr key={row.asset}>
                    <th scope="row">{assetLabels[row.asset]}</th>
                    <td>
                      <div className="value-bar">
                        <span>{current}%</span>
                        <span className="bar-track" aria-hidden="true"><span style={{ width: current + "%" }} /></span>
                      </div>
                    </td>
                    {hasReference && <td>{row.referencePercent === null ? "—" : row.referencePercent + "%"}</td>}
                    {hasReference && (
                      <td><span className="gap">{signedGap(row.differencePp)}</span>{row.directionUncertain && <small> Uncertain</small>}</td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}

function ReferenceExplanation({ allocation, assumptions }: { allocation: SelectedAllocation; assumptions?: readonly string[] }) {
  const heading = useId();
  return (
    <section className="preview-detail" aria-labelledby={heading}>
      <h2 id={heading}>Why this reference?</h2>
      <p>The lowest limit sets the mix at <strong>{allocation.weights.stocks}% stocks</strong>.</p>
      <dl className="stock-limits">
        {(Object.keys(factorLabels) as (keyof typeof factorLabels)[]).map((factor) => (
          <div key={factor}>
            <dt>
              <strong>{factorLabels[factor]}</strong>
              <span>{allocation.limits[factor].stocks}% stock limit</span>
              {allocation.binding.includes(factor) && <span className="gap">Sets the mix</span>}
            </dt>
            <dd>{allocation.limits[factor].reasons.join(" ")}</dd>
          </div>
        ))}
      </dl>
      <p>{assumptions?.slice(1).join(" ") ?? "Monthly contributions and target amounts are goal details. The mix uses timing, risk preference, and ability to absorb a loss."}</p>
      <p>Calculated {dateLabel(allocation.analysisDate)} · {allocation.version}</p>
    </section>
  );
}

function AccountEvidence({ account, save }: { account: AccountTotals; save?: EditClassification }) {
  const date = (value: string | null) => value ? new Date(value).toLocaleString() : "Update time unavailable";
  const hasMissingHoldings = account.positions.some((position) =>
    position.method === "unavailable" && position.kind !== "cash");
  const holdings = hasMissingHoldings && account.holdingsUsd === "0"
    ? "unavailable"
    : displayUsd(account.holdingsUsd) + (hasMissingHoldings ? " known" : "");
  return (
    <details className="account-evidence">
      <summary>{account.name} · {displayUsd(account.calculatedUsd)} known USD</summary>
      <p>Holdings {holdings} · Cash {displayUsd(account.cashUsd)}{account.cashComplete ? "" : " known"}</p>
      <p>SnapTrade reported total {account.reportedUsd === null ? "unavailable" : displayUsd(account.reportedUsd)}</p>
      {account.outOfBalance && <p className="field-error">{hasMissingHoldings || !account.cashComplete
        ? "The known subtotal differs from SnapTrade’s total. Some values are missing."
        : "Totals differ beyond tolerance. Refresh or review this account."}</p>}
      <p>Positions as of {date(account.positionsAsOf)} · Balances as of {date(account.balancesAsOf)}</p>
      <ul>
        {account.positions.map((position, index) => (
          <li key={index}>
            <strong>{position.label}</strong>{" · "}
            {position.usdValue === null ? position.method === "counted_in_cash" ? "Included in cash" : position.reason
              : displayUsd(position.usdValue) + (position.method === "shares_times_price" ? " (shares × USD price)" : "")}
            {position.classification
              ? <PositionClassification key={JSON.stringify([position.classification.key, position.classification.correction])}
                  info={position.classification} save={save} />
              : position.kind === "etf" && position.method === "shares_times_price" && " · Asset mix unknown"}
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ResultsPreview({ allocation, edit, portfolio, saveClassification, archived }: {
  allocation: AllocationResult;
  edit?: (step: QuestionStep) => void;
  portfolio?: PortfolioResults;
  saveClassification?: EditClassification;
  archived?: Pick<SavedView, "savedAt" | "assumptions">;
}) {
  const headingId = useId();
  const hasReference = allocation.status === "selected";
  const comparison = portfolio?.comparison ?? compareAssets(testHoldings, hasReference ? allocation.weights : null);
  return (
    <div className="preview">
      <aside className="sample-notice">
        <span>{archived ? "Saved snapshot" : portfolio ? "SnapTrade" : "Test data"}</span>
        <p>{archived && portfolio
          ? "Saved " + new Date(archived.savedAt).toLocaleString() + " · Holdings fetched " + new Date(portfolio.fetchedAt).toLocaleString()
          : portfolio ? "Fetched " + new Date(portfolio.fetchedAt).toLocaleString() + ". Brokerage data may be cached."
          : hasReference ? "Current weights use sample holdings. The reference uses your answers." : "Current weights use sample holdings."}</p>
      </aside>
      <AssetMix comparison={comparison} hasReference={hasReference} sample={!portfolio} />
      {portfolio?.exposure && <SectorPanel view={portfolio.exposure} hasReference={hasReference} />}
      {hasReference ? <ReferenceExplanation allocation={allocation} assumptions={archived?.assumptions} /> : (
        <aside className="review-note" aria-labelledby={headingId + "-reference"}>
          <h2 id={headingId + "-reference"}>Reference unavailable</h2>
          <p>{allocation.reason}</p>
          {edit && <button type="button" className="text-button" onClick={() => edit(allocation.editStep)}>Edit {allocation.editStep}</button>}
        </aside>
      )}
      {portfolio && (
        <section className="preview-detail" aria-labelledby={headingId + "-accounts"}>
          <h2 id={headingId + "-accounts"}>Account totals and holdings</h2>
          <p>{archived ? "Classifications and values from the saved comparison."
            : portfolio.correctionsAvailable ? "Open an account to review or correct classifications."
            : "Apply the M4 database migration to enable corrections and caching."}</p>
          {portfolio.accounts.map((account) => <AccountEvidence key={account.id} account={account} save={saveClassification} />)}
        </section>
      )}
    </div>
  );
}

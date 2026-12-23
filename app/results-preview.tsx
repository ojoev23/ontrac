import Decimal from "decimal.js";
import type { AllocationResult, SelectedAllocation } from "./allocation";
import { compareAssets, type Asset, type AssetComparison } from "./asset-comparison";
import { amountLabel, dateLabel, type QuestionStep } from "./questionnaire-model";
import { testHoldings } from "./test-holdings";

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

function AssetMix({ comparison, hasReference }: { comparison: AssetComparison; hasReference: boolean }) {
  const message = comparison.status === "ready" || comparison.status === "partial"
    ? null
    : unavailable[comparison.status];
  return (
    <section aria-labelledby="preview-assets">
      <div className="preview-heading">
        <div><h2 id="preview-assets">Asset mix</h2><p>Share of the sample portfolio</p></div>
        <p className="preview-total">{displayUsd(comparison.totalUsd)} <span>Sample total</span></p>
      </div>
      {message ? (
        <div className="review-note">
          <p>{message}</p>
          {comparison.status === "needs_reconciliation" && comparison.reportedTotalUsd !== null
            && <p>Reported total: {displayUsd(comparison.reportedTotalUsd)}</p>}
        </div>
      ) : (
        <>
          {comparison.status === "partial" && (
            <p className="field-hint">{displayedNumber(comparison.coveragePercent ?? "0").toFixed()}% classified. Unknown holdings can affect differences.</p>
          )}
          <table className="comparison">
            <caption className="sr-only">Sample asset mix</caption>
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

function ReferenceExplanation({ allocation }: { allocation: SelectedAllocation }) {
  return (
    <section className="preview-detail" aria-labelledby="reference-explanation">
      <h2 id="reference-explanation">Why this reference?</h2>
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
      <p>Monthly contributions and target amounts are goal details. The mix uses timing, risk preference, and ability to absorb a loss.</p>
      <p>Calculated {dateLabel(allocation.analysisDate)} · {allocation.version}</p>
    </section>
  );
}

export function ResultsPreview({ allocation, edit }: {
  allocation: AllocationResult;
  edit: (step: QuestionStep) => void;
}) {
  const hasReference = allocation.status === "selected";
  const comparison = compareAssets(testHoldings, hasReference ? allocation.weights : null);
  return (
    <div className="preview">
      <aside className="sample-notice">
        <span>Test data</span>
        <p>{hasReference ? "Current weights use sample holdings. The reference uses your answers." : "Current weights use sample holdings."}</p>
      </aside>
      <AssetMix comparison={comparison} hasReference={hasReference} />
      {hasReference ? comparison.rows.length > 0 && <ReferenceExplanation allocation={allocation} /> : (
        <aside className="review-note" aria-labelledby="withheld-reference">
          <h2 id="withheld-reference">Reference unavailable</h2>
          <p>{allocation.reason}</p>
          <button type="button" className="text-button" onClick={() => edit(allocation.editStep)}>Edit {allocation.editStep}</button>
        </aside>
      )}
    </div>
  );
}

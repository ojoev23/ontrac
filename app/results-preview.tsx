type Row = {
  label: string;
  current: number;
  reference: number;
  gap: string;
};

const assetRows: Row[] = [
  { label: "Stocks", current: 60, reference: 50, gap: "+10" },
  { label: "Bonds", current: 30, reference: 40, gap: "−10" },
  { label: "Cash / short-term", current: 10, reference: 10, gap: "0" },
];

const sectorRows: Row[] = [
  { label: "Technology", current: 40, reference: 30, gap: "+10" },
  { label: "Financials", current: 20, reference: 25, gap: "−5" },
  { label: "Other sectors", current: 40, reference: 45, gap: "−5" },
];

function Comparison({ rows, title, holdingsOnly }: {
  rows: Row[];
  title: string;
  holdingsOnly: boolean;
}) {
  return (
    <table className="comparison">
      <caption className="sr-only">{title}</caption>
      <thead>
        <tr>
          <th scope="col">Category</th>
          <th scope="col">Current</th>
          {!holdingsOnly && <th scope="col">Reference</th>}
          {!holdingsOnly && <th scope="col">Gap (pp)</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ label, current, reference, gap }) => (
          <tr key={label}>
            <th scope="row">{label}</th>
            <td>
              <div className="value-bar">
                <span>{current}%</span>
                <span className="bar-track" aria-hidden="true"><span style={{ width: current + "%" }} /></span>
              </div>
            </td>
            {!holdingsOnly && <td>{reference}%</td>}
            {!holdingsOnly && <td><span className="gap">{gap}</span></td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function ResultsPreview({ holdingsOnly }: { holdingsOnly: boolean }) {
  return (
    <div className="preview">
      <aside className="sample-notice">
        <span>Test data</span>
        <p>Fixed example amounts and percentages. Your answers don’t change these numbers.</p>
      </aside>
      <section aria-labelledby="preview-assets">
        <div className="preview-heading">
          <div><h2 id="preview-assets">Asset mix</h2><p>Share of the sample portfolio</p></div>
          <p className="preview-total">$10,000 <span>Sample total</span></p>
        </div>
        <Comparison rows={assetRows} title="Sample asset mix" holdingsOnly={holdingsOnly} />
      </section>
      <section aria-labelledby="preview-sectors">
        <div className="preview-heading">
          <div><h2 id="preview-sectors">Stock sectors</h2><p>Share of the sample stocks</p></div>
        </div>
        <Comparison rows={sectorRows} title="Sample stock sectors" holdingsOnly={holdingsOnly} />
      </section>
      {!holdingsOnly && (
        <section className="preview-detail" aria-labelledby="preview-detail">
          <h2 id="preview-detail">Reading the comparison</h2>
          <p>The sample stock share is 60% and the reference is 50%. The gap is 10 percentage points.</p>
        </section>
      )}
    </div>
  );
}

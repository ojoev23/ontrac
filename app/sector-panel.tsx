import Decimal from "decimal.js";
import { useId, useState } from "react";
import { assets, assetNames, sectors, sectorNames, type Change, type ClassificationView,
  type ExposureView, type Fractions, type Source, type Split } from "./exposure";
import { ComparisonGap, ComparisonValue, displayUsd, shareUsd } from "./comparison-display";

const percent = (value: string | null) => value === null ? "—" : new Decimal(value).toDecimalPlaces(2).toFixed() + "%";

export function SourceLine({ source }: { source: Source }) {
  return <span className="source-line">
    <a href={source.url} target="_blank" rel="noreferrer">{source.ticker} · TickerInside</a>
    {" · "}{source.asOf ?? "Update time unavailable"}
    {source.stale && source.asOf && " · Over 90 days old"}
    {source.fetched && " · Fetched " + new Date(source.fetched).toLocaleString()}
    {source.cached && " · Cached"}
    {source.issue && " · " + source.issue}
  </span>;
}

export function SectorPanel({ view, hasReference }: { view: ExposureView; hasReference: boolean }) {
  const heading = useId();
  const partial = view.unknown !== "0" || view.targetUnknown !== "0";
  return (
    <section className="preview-detail sector-panel" aria-labelledby={heading}>
      <h2 id={heading}>Stock sectors</h2>
      {view.equity === null ? <p>No confirmed equity to break down by sector.</p> : (
        <p>{displayUsd(view.equity)} confirmed equity · {percent(view.coverage)} classified by sector</p>
      )}
      {view.benchmark.length > 0 ? (
        <p>Benchmark · 70% VTI + 30% VXUS · {view.benchmarkCoverage === null
          ? "Unavailable, fund stock share missing" : percent(view.benchmarkCoverage) + " classified"}</p>
      ) : <p>{hasReference ? "The cash-only reference has no sector target." : "No sector target for this goal."}</p>}
      {view.rows.length > 0 && <>
        {view.targetUnknown !== null && partial && <p>Observed gaps are uncertain where unknown shares could change the direction.</p>}
        <table className="comparison sector-table" aria-describedby={view.targetUnknown !== null ? heading + "-dollars" : undefined}>
          <caption className="sr-only">Share of confirmed equity by sector</caption>
          <thead><tr><th scope="col">Sector</th><th scope="col" className="comparison-current">Current</th>
            <th scope="col" className="comparison-reference">Reference</th><th scope="col">Gap (pp)</th></tr></thead>
          <tbody>
            {view.rows.map(row => (
              <tr key={row.key}>
                <th scope="row">{sectorNames[row.key]}</th>
                <ComparisonValue side="current" percent={row.current} usd={row.usd} />
                <ComparisonValue side="reference" percent={row.target} usd={shareUsd(view.equity, row.target)} />
                <ComparisonGap value={row.gap} uncertain={row.uncertain} />
              </tr>
            ))}
            <tr><th scope="row">Unknown</th>
              <ComparisonValue side="current" percent={view.unknown} usd={shareUsd(view.equity, view.unknown)} />
              <ComparisonValue side="reference" percent={view.targetUnknown} usd={shareUsd(view.equity, view.targetUnknown)} />
              <td>—</td>
            </tr>
          </tbody>
        </table>
        {view.targetUnknown !== null && <p id={heading + "-dollars"}>Reference dollars are estimated using the current confirmed equity total.</p>}
      </>}
      {(view.portfolio.length > 0 || view.benchmark.length > 0) && <details className="account-evidence">
        <summary>Sector sources and dates</summary>
        {view.portfolio.length > 0 && <><p>Portfolio</p>
          {view.portfolio.map(source => <SourceLine key={source.url} source={source} />)}</>}
        {view.benchmark.length > 0 && <><p>Benchmark</p>
          {view.benchmark.map(source => <SourceLine key={source.url} source={source} />)}</>}
      </details>}
      <p>Sector shares use confirmed equity. Ontrac adjusts fund percentages for stock exposure and blends the benchmark.
        {" "}<a href="https://tickerinside.com/how-the-numbers-are-produced/#sectors" target="_blank" rel="noreferrer">TickerInside</a>
        {" · "}<a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></p>
    </section>
  );
}

export type EditClassification = (change: Change) => void;
const editable = assets.filter(asset => asset !== "unknown");

function readPercent(value: string) {
  if (!value) return new Decimal(0);
  return /^\d{1,3}(\.\d{1,8})?$/.test(value) ? new Decimal(value).div(100) : new Decimal(NaN);
}

function CorrectionEditor({ info, save, cancel }: { info: ClassificationView; save: EditClassification; cancel: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() => {
    const fractions = { ...info.assets, ...info.correction?.sectors };
    return Object.fromEntries(Object.entries(fractions).map(([key, v]) => [key, new Decimal(v).times(100).toFixed()]));
  });
  const sum = (keys: string[]) => keys.reduce((n, k) => n.plus(readPercent(values[k])), new Decimal(0));
  const total = sum(editable);
  const stock = readPercent(values.stocks);
  const sectorTotal = stock.gt(0) ? sum(sectors) : new Decimal(0);
  const valid = total.lte(1) && sectorTotal.lte(1);
  function field(key: string, label: string) {
    return <label key={key}>{label} %
      <input inputMode="decimal" value={values[key] ?? ""} maxLength={12}
        onChange={event => setValues({ ...values, [key]: event.target.value })} />
    </label>;
  }
  function submit() {
    if (!valid || !info.key) return;
    const split = Object.fromEntries(editable.map(key => [key, readPercent(values[key]).toFixed()])) as Split;
    split.unknown = new Decimal(1).minus(total).toFixed();
    const shares: Fractions = {};
    if (stock.gt(0)) {
      for (const sector of sectors) {
        if (readPercent(values[sector]).gt(0)) shares[sector] = readPercent(values[sector]).toFixed();
      }
    }
    save({ key: info.key, correction: { assets: split, sectors: shares } });
  }
  return <div className="classification-editor">
    <p>Applies to this instrument across your accounts. Any remainder stays Unknown.</p>
    <div className="split-fields">{editable.map(key => field(key, assetNames[key]))}</div>
    {stock.gt(0) && <details>
      <summary>Sector percentages of the stock portion</summary>
      <div className="split-fields">{sectors.map(key => field(key, sectorNames[key]))}</div>
    </details>}
    {valid ? <p>Unknown assets {percent(new Decimal(1).minus(total).times(100).toFixed())}
      {stock.gt(0) && " · Unknown sectors " + percent(new Decimal(1).minus(sectorTotal).times(100).toFixed())}</p>
      : <p role="alert">Enter positive percentages or zero. Each group can total up to 100%.</p>}
    <div className="portfolio-actions">
      <button type="button" className="primary-button" disabled={!valid} onClick={submit}>Apply correction</button>
      <button type="button" className="back-button" onClick={cancel}>Cancel</button>
    </div>
  </div>;
}

export function PositionClassification({ info, save }: { info: ClassificationView; save?: EditClassification }) {
  const [editing, setEditing] = useState(false);
  return <div className="classification">
    <strong>{info.correction ? "User-entered" : "Imported"}</strong>
    {" · "}{assets.filter(key => info.assets[key] !== "0").map(key =>
      percent(new Decimal(info.assets[key]).times(100).toFixed()) + " " + assetNames[key]).join(" · ")}
    {!info.correction && info.reason && " · " + info.reason}
    <SourceLine source={info.source} />
    {editing && save ? <CorrectionEditor info={info} save={save} cancel={() => setEditing(false)} />
      : info.key && save && <>
        <button type="button" className="text-button" onClick={() => setEditing(true)}>Correct {info.source.ticker}</button>
        {info.correction && <button type="button" className="text-button"
          onClick={() => save({ key: info.key!, correction: null })}>Reset to imported</button>}
      </>}
  </div>;
}

import Decimal from "decimal.js";
import { amountLabel } from "./questionnaire-model";

const Money = Decimal.clone({ precision: 60 });

function formatAmount(amount: Decimal) {
  const rounded = amount.toDecimalPlaces(2);
  return (rounded.isNegative() ? "−" : "") + amountLabel(rounded.abs().toFixed());
}

export function displayUsd(value: string) {
  return formatAmount(new Money(value));
}

export function shareUsd(total: string | null, percent: string | number | null) {
  return total === null || percent === null ? null : new Money(total).times(percent).div(100).toFixed();
}

export function ComparisonValue({ side, percent, usd }: {
  side: "current" | "reference";
  percent: string | number | null;
  usd: string | null;
}) {
  return (
    <td className={`comparison-${side}`}>
      <span className="comparison-percent">{percent === null ? "—" : new Money(percent).toDecimalPlaces(2).toFixed() + "%"}</span>
      {usd !== null && <small className="comparison-amount">{displayUsd(usd)}</small>}
    </td>
  );
}

export function ComparisonGap({ value, uncertain = false }: { value: string | null; uncertain?: boolean }) {
  if (value === null) return <td>—</td>;
  const rounded = new Money(value).toDecimalPlaces(2);
  const direction = rounded.isZero() ? "zero" : rounded.isPositive() ? "positive" : "negative";
  const sign = direction === "positive" ? "+" : direction === "negative" ? "−" : "";
  return (
    <td>
      <span className="gap" data-direction={direction}>{sign + rounded.abs().toFixed()}</span>
      {uncertain && <small className="comparison-uncertain">Uncertain</small>}
    </td>
  );
}

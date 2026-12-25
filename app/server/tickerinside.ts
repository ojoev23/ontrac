import "server-only";
import { createHash } from "node:crypto";
import Decimal from "decimal.js";
import { z } from "zod";
import type { AccountPosition } from "snaptrade-typescript-sdk";
import { sectors, single, taxonomy, type Classification, type Fractions, type Source } from "../exposure";
import { database, type Config } from "./config";

const D = Decimal.clone({ precision: 60 });
const day = 86_400_000;
const tickerPattern = /^[A-Z][A-Z0-9]{0,9}(?:[.-][A-Z0-9]{1,3})?$/;
const venues: Record<string, string> = {
  NASDAQ: "XNAS", XNGS: "XNAS", XNMS: "XNAS", XNCM: "XNAS", XNAS: "XNAS",
  NYSE: "XNYS", XNYS: "XNYS", NYSEARCA: "ARCX", ARCA: "ARCX", ARCX: "ARCX",
  NYSEAMERICAN: "XASE", AMEX: "XASE", XASE: "XASE", BATS: "BATS", CBOEBZX: "BATS",
};
function venue(value?: string | null) {
  const name = value?.toUpperCase().replace(/[ -]/g, "");
  return name && Object.hasOwn(venues, name) ? venues[name] : name || null;
}

export type Identity = {
  ticker: string; kind: "etf" | "stock"; exchange: string | null; figi: string | null; key: string | null;
};
export function identify(instrument: AccountPosition["instrument"]): Identity | null {
  if (instrument?.kind !== "stock" && instrument?.kind !== "etf") return null;
  const ticker = instrument.symbol?.toUpperCase();
  if (!ticker || !tickerPattern.test(ticker) || (instrument.raw_symbol && instrument.raw_symbol.toUpperCase() !== ticker)) return null;
  const exchange = venue(instrument.exchange);
  const figi = instrument.figi_instrument?.figi_share_class || null;
  const key = instrument.id || exchange || figi
    ? createHash("sha256").update(JSON.stringify([instrument.kind, instrument.id, ticker, exchange, figi])).digest("hex") : null;
  return { ticker, kind: instrument.kind, exchange, figi, key };
}
export const benchmarks: Identity[] = [
  { ticker: "VTI", kind: "etf", exchange: "ARCX", figi: "BBG001SHTB03", key: null },
  { ticker: "VXUS", kind: "etf", exchange: "XNAS", figi: "BBG001TJR1D8", key: null },
];
function path(id: Identity) {
  return (id.kind === "stock" ? "sec/" : "fund/") + id.ticker.toLowerCase();
}
const percent = z.number().min(0).max(100);
const schema = z.object({
  ticker: z.string(), license: z.literal("CC BY 4.0"),
  identifiers: z.object({
    asset_type: z.string(), exchange: z.string().nullish(), share_class_figi: z.string().nullish(),
  }),
  sector: z.string().nullish(), as_of: z.iso.date().nullish(), holdings_as_of: z.iso.date().nullish(),
  report_date: z.iso.date().nullish(), stock_pct: percent.nullish(),
  holdings_kind: z.string().nullish(),
  category: z.object({ asset_class: z.string().nullish() }).nullish(),
  breakdown: z.object({
    sectors_pct: z.record(z.string(), percent).nullish(), sectors_stated: z.boolean().optional(),
    other_funds_pct: percent.nullish(),
  }).nullish(),
});
type Data = z.infer<typeof schema>;
type PublicRecord = {
  ticker: string; kind: string; exchange: string | null; figi: string | null;
  url: string; asOf: string | null; fetched: string; license: string;
  split: Classification | null; reason: string | null;
};

function classify(data: Data): Classification | null {
  if (data.identifiers.asset_type === "stock") {
    const name = data.sector?.trim().toLowerCase().replaceAll(" ", "_");
    const key = sectors.find(s => s === (name === "information_technology" ? "technology" : name));
    return { assets: single("stocks"), whole: key ? { [key]: "1" } : {} };
  }
  const category = data.category?.asset_class;
  if (category === "bond" && data.holdings_kind === "bond") return { assets: single("bonds"), whole: {} };
  // A multi-asset label, underlying fund holdings or an equity name alone cannot establish a split.
  if (category !== "equity" || !data.stock_pct || data.breakdown?.other_funds_pct) return null;
  const stocks = new D(data.stock_pct).div(100);
  const whole: Fractions = {};
  let named = new D(0);
  for (const sector of sectors) {
    const percent = data.breakdown?.sectors_pct?.[sector];
    if (percent && data.breakdown?.sectors_stated !== false) {
      whole[sector] = new D(percent).div(100).toFixed();
      named = named.plus(whole[sector]!);
    }
  }
  // Never inflate equity or normalize missing sectors away.
  return {
    assets: { ...single("unknown"), stocks: stocks.toFixed(), unknown: new D(1).minus(stocks).toFixed() },
    whole: named.gt(stocks) ? {} : whole,
  };
}

export function parsePublicRecord(raw: unknown, id: Identity, fetched: string): PublicRecord | null {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return null;
  const data = parsed.data;
  const ids = data.identifiers;
  if (data.ticker !== id.ticker || ids.asset_type !== id.kind) return null;
  const split = classify(data);
  const asOf = id.kind === "stock" ? data.as_of : data.holdings_as_of ?? data.report_date;
  const url = "https://tickerinside.com/" + (id.kind === "stock" ? "stock/" : "etf/") + id.ticker.toLowerCase() + "/";
  return {
    ticker: data.ticker, kind: ids.asset_type, exchange: venue(ids.exchange), figi: ids.share_class_figi ?? null,
    url: (raw as { page_url?: string }).page_url === url ? url : apiUrl(id),
    asOf: asOf ?? null, fetched, license: data.license, split,
    reason: !split ? "No verified fund split" : split.assets.stocks !== "0" && !Object.keys(split.whole).length
      ? "Sector data unavailable" : null,
  };
}

function apiUrl(id: Identity) {
  return "https://tickerinside.com/api/v1/" + path(id) + ".json";
}
type Lookup = { record: PublicRecord | null; cached: boolean; issue: string | null };
export function match(id: Identity, lookup?: Lookup) {
  const data = lookup?.record;
  const sameExchange = !!(data?.exchange && id.exchange && venue(id.exchange) === data.exchange && Object.hasOwn(venues, data.exchange));
  const sameFigi = !!(data?.figi && id.figi && data.figi === id.figi);
  const conflict = (data?.figi && id.figi && !sameFigi)
    || (data?.exchange && id.exchange && venue(id.exchange) !== data.exchange);
  const verified = data && data.ticker === id.ticker && data.kind === id.kind && !conflict && (sameExchange || sameFigi);
  const source: Source = {
    ticker: id.ticker, url: data?.url ?? apiUrl(id), asOf: data?.asOf ?? null, fetched: data?.fetched ?? null,
    cached: lookup?.cached ?? false, stale: !data?.asOf || Date.now() - Date.parse(data.asOf) > day * 90,
    issue: lookup?.issue ?? null,
  };
  const reason = !data ? "Source unavailable" : !verified ? "Instrument match unverified" : data.reason;
  // A broker-identified stock is equity even when we cannot verify its sector.
  const split = verified && data.split ? data.split
    : { assets: single(id.kind === "stock" && !conflict ? "stocks" : "unknown"), whole: {} };
  return { split, source, reason };
}

export async function loadSources(config: Config, ids: Identity[]) {
  const unique = new Map(ids.map(id => [path(id), id]));
  const results = new Map<string, Lookup>();
  const db = database(config);
  const installed = (await db.query(
    "select to_regclass('ontrac.instrument_classifications') is not null and to_regclass('ontrac.classification_overrides') is not null as ready"
  )).rows[0].ready as boolean;
  const cached = installed ? await db.query<{instrument_key: string; classification: PublicRecord}>(
    "select instrument_key, classification from ontrac.instrument_classifications where instrument_key=any($1::text[]) and taxonomy_id=$2",
    [[...unique.keys()], taxonomy]) : { rows: [] };
  const previous = new Map(cached.rows.map(row => [row.instrument_key, row.classification]));
  const deadline = AbortSignal.timeout(10_000);
  const queue = unique.entries();
  async function worker() {
    for (const [key, id] of queue) {
      const last = previous.get(key);
      if (last && Date.now() - Date.parse(last.fetched) < day) {
        results.set(key, { record: last, cached: true, issue: null });
        continue;
      }
      let record: PublicRecord | null = null;
      let outage = false;
      try {
        const response = await fetch(apiUrl(id), {
          redirect: "error", cache: "no-store", signal: AbortSignal.any([deadline, AbortSignal.timeout(4000)]),
        });
        if (response.ok) {
          const raw = await response.json();
          record = parsePublicRecord(raw, id, new Date().toISOString());
          // A changed identity must never inherit the previous instrument's data.
          outage = !record && raw?.ticker === id.ticker && raw?.identifiers?.asset_type === id.kind;
        } else {
          outage = response.status === 429 || response.status >= 500;
        }
      } catch { outage = true; }
      if (outage && last?.asOf && last.split) {
        results.set(key, { record: last, cached: true, issue: "Refresh failed, showing last dated data" });
        continue;
      }
      results.set(key, { record, cached: false, issue: record ? null : "Lookup unavailable" });
      if (installed && record && (record.asOf || !last?.asOf)) {
        await db.query(
          `insert into ontrac.instrument_classifications (instrument_key,taxonomy_id,source_url,source_as_of,retrieved_at,classification)
           values ($1,$2,$3,$4,$5,$6) on conflict (instrument_key) do update set
           taxonomy_id=excluded.taxonomy_id,source_url=excluded.source_url,source_as_of=excluded.source_as_of,
           retrieved_at=excluded.retrieved_at, classification=excluded.classification
           where ontrac.instrument_classifications.retrieved_at < excluded.retrieved_at`,
          [key, taxonomy, record.url, record.asOf, record.fetched, record]);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, unique.size) }, worker));
  return { installed, lookup: (id: Identity) => match(id, results.get(path(id))) };
}

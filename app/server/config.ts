import "server-only";
import { Pool, type PoolClient } from "pg";
import { z } from "zod";

const envSchema = z.object({
  ONTRAC_APP_ORIGIN: z.url(),
  ONTRAC_DATABASE_URL: z.url(),
  SNAPTRADE_OAUTH_CLIENT_ID: z.string().min(1),
  SNAPTRADE_OAUTH_CLIENT_SECRET: z.string().min(1),
  ONTRAC_TOKEN_KEY: z.base64().refine((s) => Buffer.from(s, "base64").length === 32),
});

export const callbackPath = "/oauth/snaptrade/callback";
const loopback = new Set(["localhost", "127.0.0.1", "[::1]"]);

export type Config = {
  origin: string;
  redirectUri: string;
  databaseUrl: string;
  dbCa: string | undefined;
  clientId: string;
  clientSecret: string;
  key: Buffer;
  keyVersion: string;
};

export function configuration(): Config | null {
  const values = Object.fromEntries(Object.keys(envSchema.shape).map((key) => [key, process.env[key]]));
  if (Object.values(values).every((value) => !value)) return null;
  const parsed = envSchema.safeParse(values);
  if (!parsed.success) throw new Problem(503, "Set up SnapTrade and database access before connecting.");
  const env = parsed.data;
  const origin = new URL(env.ONTRAC_APP_ORIGIN);
  const database = new URL(env.ONTRAC_DATABASE_URL);
  if ((origin.protocol !== "https:" && !(origin.protocol === "http:" && loopback.has(origin.hostname)))
    || origin.origin !== origin.href.replace(/\/$/, "")
    || !["postgres:", "postgresql:"].includes(database.protocol)) {
    throw new Problem(503, "Check the Ontrac app origin and PostgreSQL connection settings.");
  }
  return {
    origin: origin.origin,
    redirectUri: origin.origin + callbackPath,
    databaseUrl: database.href,
    dbCa: process.env.ONTRAC_DATABASE_CA?.replace(/\\n/g, "\n"),
    clientId: env.SNAPTRADE_OAUTH_CLIENT_ID,
    clientSecret: env.SNAPTRADE_OAUTH_CLIENT_SECRET,
    key: Buffer.from(env.ONTRAC_TOKEN_KEY, "base64"),
    keyVersion: process.env.ONTRAC_TOKEN_KEY_VERSION || "v1",
  };
}

let pool: Pool | undefined;

export function database(config: Config): Pool {
  if (pool) return pool;
  const url = new URL(config.databaseUrl);
  const tls = !loopback.has(url.hostname);
  // Use an explicit verified TLS configuration. Connection-string SSL options
  // otherwise replace pg's supplied SSL settings.
  url.search = "";
  pool = new Pool({
    connectionString: url.href,
    ssl: tls ? { rejectUnauthorized: true, ca: config.dbCa } : false,
    max: 4,
    connectionTimeoutMillis: 3500,
    idleTimeoutMillis: 10_000,
    query_timeout: 10_000,
  });
  pool.on("error", () => { /* Requests report database errors without credentials. */ });
  return pool;
}

export async function transaction<T>(config: Config, action: (client: PoolClient) => Promise<T>) {
  const client = await database(config).connect();
  try {
    await client.query("begin");
    await client.query("set local lock_timeout = '4s'");
    await client.query("set local statement_timeout = '6s'");
    await client.query("set local idle_in_transaction_session_timeout = '16s'");
    const result = await action(client);
    await client.query("commit");
    return result;
  } catch (error) {
    try { await client.query("rollback"); } catch { /* The pool removes broken connections. */ }
    throw error;
  } finally {
    client.release();
  }
}

export class Problem extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

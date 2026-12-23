import "server-only";
import axios from "axios";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { Snaptrade, SnaptradeAuth, SnaptradeOAuth, type SnaptradeOAuthTokenResponse } from "snaptrade-typescript-sdk";
import { Problem, type Config } from "./config";

export const issuer = "https://api.snaptrade.com";
const scope = "read openid";
const signingKeys = createRemoteJWKSet(new URL("/.well-known/jwks.json", issuer), { timeoutDuration: 5000 });

export function oauth(config: Config) {
  return new SnaptradeOAuth({
    clientId: config.clientId, clientSecret: config.clientSecret, redirectUri: config.redirectUri,
    issuer, authorizationEndpoint: "https://dashboard.snaptrade.com/oauth/authorize",
    tokenEndpoint: issuer + "/oauth/token/", revocationEndpoint: issuer + "/oauth/revoke_token/",
    axios: axios.create({ timeout: 7000, maxRedirects: 0 }),
  });
}

export function readClient(accessToken: string, signal?: AbortSignal) {
  return new Snaptrade({
    auth: SnaptradeAuth.oauth({ accessToken }),
    baseOptions: { timeout: 7000, maxRedirects: 0, signal },
  });
}

export type ReadClient = ReturnType<typeof readClient>;
export type TokenPair = { accessToken: string; refreshToken: string };
export type Grant = TokenPair & { scopes: string[]; expiresAt: Date };

export function readGrant(tokens: SnaptradeOAuthTokenResponse, previousScopes = scope.split(" ")): Grant {
  const scopes = tokens.scope?.trim().split(/\s+/) ?? previousScopes;
  if (!tokens.accessToken || !tokens.refreshToken || !tokens.expiresIn || !Number.isSafeInteger(tokens.expiresIn)
    || tokens.expiresIn < 1 || tokens.expiresIn > 86400 * 7
    || (tokens.tokenType && tokens.tokenType.toLowerCase() !== "bearer")
    || !scopes.includes("read") || scopes.some((item) => item !== "read" && item !== "openid")) {
    throw new Problem(502, "SnapTrade did not return a usable read-only authorization.");
  }
  return {
    accessToken: tokens.accessToken, refreshToken: tokens.refreshToken,
    scopes, expiresAt: new Date(Date.now() + tokens.expiresIn * 1000),
  };
}

export async function authorizationUrl(config: Config, nonce: string) {
  const flow = await oauth(config).createAuthorizationUrl({ scope });
  const url = new URL(flow.url);
  url.searchParams.set("nonce", nonce);
  return { url: url.href, state: flow.state, codeVerifier: flow.codeVerifier };
}

export async function verifiedIdentity(raw: Record<string, unknown>, nonce: string, clientId: string, keys: JWTVerifyGetKey = signingKeys) {
  if (typeof raw.id_token !== "string") throw new Error("ID token missing.");
  const { payload } = await jwtVerify(raw.id_token, keys, {
    issuer, audience: clientId, algorithms: ["RS256"],
    requiredClaims: ["iss", "aud", "exp", "iat", "sub", "nonce"],
    maxTokenAge: "10 minutes",
    clockTolerance: 10,
  });
  const multiAudience = Array.isArray(payload.aud) && payload.aud.length > 1;
  if (payload.nonce !== nonce || !payload.sub || ((multiAudience || payload.azp !== undefined) && payload.azp !== clientId)) {
    throw new Error("ID token does not match this authorization.");
  }
  return { issuer, subject: payload.sub };
}

export function upstreamStatus(error: unknown) {
  if (typeof error !== "object" || error === null) return undefined;
  if ("status" in error && typeof error.status === "number") return error.status;
  if (axios.isAxiosError(error)) return error.response?.status;
  return undefined;
}

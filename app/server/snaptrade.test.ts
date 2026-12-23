import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import { describe, expect, it, vi } from "vitest";
import { authorizationUrl, issuer, readGrant, verifiedIdentity } from "./snaptrade";
import { randomSecret, seal, unseal } from "./secret-storage";
import type { Config } from "./config";

vi.mock("server-only", () => ({}));

const config: Config = {
  origin: "http://localhost:3000", redirectUri: "http://localhost:3000/oauth/snaptrade/callback",
  databaseUrl: "postgres://localhost/fake", dbCa: undefined,
  clientId: "test-ontrac", clientSecret: "server-only-test-secret",
  key: Buffer.alloc(32, 1), keyVersion: "v1",
};

describe("read-only SnapTrade OAuth", () => {
  it("creates a read-only, state-bound authorization URL with S256 and nonce", async () => {
    const nonce = randomSecret();
    const flow = await authorizationUrl(config, nonce);
    const url = new URL(flow.url);
    expect(url.origin).toBe("https://dashboard.snaptrade.com");
    expect(url.searchParams.get("state")).toBe(flow.state);
    expect(url.searchParams.get("nonce")).toBe(nonce);
    expect(url.searchParams.get("scope")?.split(" ").sort()).toEqual(["openid", "read"]);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    expect(url.searchParams.get("code_challenge")).toHaveLength(43);
    expect(url.searchParams.get("redirect_uri")).toBe(config.redirectUri);
    expect(flow.url).not.toContain(config.clientSecret);
  });

  it("requires a signed ID token from the expected issuer, audience, and nonce", async () => {
    const { privateKey, publicKey } = await generateKeyPair("RS256");
    const keys = createLocalJWKSet({ keys: [{ ...await exportJWK(publicKey), kid: "unit" }] });
    const make = (tokenIssuer: string, audience: string) => new SignJWT({ nonce: "expected" })
      .setProtectedHeader({ alg: "RS256", kid: "unit" })
      .setIssuer(tokenIssuer).setAudience(audience).setSubject("verified-user")
      .setIssuedAt().setExpirationTime("5m").sign(privateKey);
    const token = await make(issuer, config.clientId);
    await expect(verifiedIdentity({ id_token: token }, "expected", config.clientId, keys))
      .resolves.toEqual({ issuer, subject: "verified-user" });
    await expect(verifiedIdentity({ id_token: token }, "other", config.clientId, keys)).rejects.toThrow();
    await expect(verifiedIdentity({ id_token: await make(issuer, "other") }, "expected", config.clientId, keys)).rejects.toThrow();
    await expect(verifiedIdentity({ id_token: await make("https://wrong.example", config.clientId) }, "expected", config.clientId, keys)).rejects.toThrow();
  });

  it("encrypts tokens with owner context and an explicit key version", () => {
    const value = { refreshToken: "only-on-server" };
    const encoded = seal(config, "tokens:owner", value);
    expect(encoded).not.toContain(value.refreshToken);
    expect(unseal(config, "tokens:owner", "v1", encoded)).toEqual(value);
    expect(() => unseal(config, "tokens:another-owner", "v1", encoded)).toThrow();
    expect(() => unseal(config, "tokens:owner", "v2", encoded)).toThrow();
  });

  it("rejects trade scope and an incomplete refresh pair", () => {
    expect(() => readGrant({
      accessToken: "a", refreshToken: "r", expiresIn: 3600, scope: "openid read trade", raw: {},
    })).toThrow("read-only");
    expect(() => readGrant({ accessToken: "a", expiresIn: 3600, raw: {} })).toThrow("read-only");
  });
});

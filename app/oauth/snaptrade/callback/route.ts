import { NextRequest, NextResponse } from "next/server";
import { configuration, type Config } from "../../../server/config";
import { issuer, oauth, readGrant, verifiedIdentity } from "../../../server/snaptrade";
import { consumeAttempt, cookieDigest, installAuthorization, sessionCookie, sessionSeconds } from "../../../server/snaptrade-store";

export const runtime = "nodejs";

function redirect(status: "connected" | "denied" | "error", cookie?: string) {
  const response = new NextResponse(null, {
    status: 303,
    headers: {
      Location: "/?snaptrade=" + status,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
  if (cookie) response.cookies.set(sessionCookie, cookie, { secure: true, httpOnly: true, sameSite: "lax", path: "/", maxAge: sessionSeconds });
  return response;
}

function single(query: URLSearchParams, name: string) {
  const values = query.getAll(name);
  return values.length === 1 && values[0] ? values[0] : null;
}

export async function GET(request: NextRequest) {
  let config: Config | null = null;
  let issuedRefreshToken: string | undefined;
  try {
    config = configuration();
    const session = cookieDigest(request.cookies.get(sessionCookie)?.value);
    const query = request.nextUrl.searchParams;
    const state = single(query, "state");
    if (!config || !session || !state || state.length > 256) return redirect("error");

    const attempt = await consumeAttempt(config, session, state);
    if (!attempt || (query.has("iss") && single(query, "iss") !== issuer)) return redirect("error");
    if (query.has("error")) return redirect("denied");
    const code = single(query, "code");
    if (!code || code.length > 8192) return redirect("error");

    const tokens = await oauth(config).exchangeCode({ code, codeVerifier: attempt.codeVerifier });
    issuedRefreshToken = tokens.refreshToken;
    const grant = readGrant(tokens);
    if (!grant.scopes.includes("openid")) throw new Error("Identity scope missing.");
    const identity = await verifiedIdentity(tokens.raw, attempt.nonce, config.clientId);
    const cookie = await installAuthorization(config, session, identity, grant, attempt.draft, attempt.acceptedAt);
    return redirect("connected", cookie);
  } catch {
    if (config && issuedRefreshToken) {
      await oauth(config).revokeToken({ token: issuedRefreshToken, tokenTypeHint: "refresh_token" }).catch(() => {});
    }
    return redirect("error");
  }
}

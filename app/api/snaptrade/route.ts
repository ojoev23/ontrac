import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { draftSchema } from "../../questionnaire-model";
import { changeSchema } from "../../exposure";
import { configuration, Problem } from "../../server/config";
import { refreshAccounts, selectedPortfolio } from "../../server/portfolio";
import { beginDraft, deleteAnalysis, listAnalyses, openAnalysis, saveAnalysis } from "../../server/analyses";
import { randomSecret } from "../../server/secret-storage";
import { authorizationUrl } from "../../server/snaptrade";
import { cookieDigest, disconnect, findSession, guestSeconds, saveAttempt, sessionCookie, sessionView, signOut, updateDraft } from "../../server/snaptrade-store";

export const runtime = "nodejs";
export const maxDuration = 45;

const draftKey = { draftId: z.uuid(), revision: z.int().positive() };
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("connect"), draft: draftSchema }),
  z.object({ action: z.literal("accounts") }),
  z.object({ action: z.literal("save"), ...draftKey, draft: draftSchema }),
  z.object({
    action: z.literal("compare"), ...draftKey,
    change: changeSchema.optional(),
    accountIds: z.array(z.uuid()).min(1), analysisDate: z.iso.date(),
  }),
  z.object({ action: z.literal("disconnect") }),
  z.object({ action: z.literal("sign-out") }),
  z.strictObject({ action: z.literal("save-analysis"), ...draftKey, title: z.string().trim().min(1).max(100), requestId: z.uuid() }),
  z.strictObject({ action: z.literal("list-analyses"), after: z.uuid().optional() }),
  z.strictObject({ action: z.literal("open-analysis"), id: z.uuid() }),
  z.strictObject({ action: z.literal("delete-analysis"), id: z.uuid() }),
  z.strictObject({ action: z.literal("new-draft"), ...draftKey, from: z.uuid().optional() }),
]);

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function errorResponse(error: unknown) {
  if (typeof error === "object" && error !== null && "code" in error && "message" in error
    && ["42703", "42P01", "42P10"].some(code => code === error.code)
    && /is_active|latest_comparison|saved_analyses|ON CONFLICT/.test(String(error.message))) {
    return json({ error: "Apply the M5 database migration (003_saved_analyses.sql), then reload Ontrac." }, 503);
  }
  return error instanceof Problem ? json({ error: error.message }, error.status)
    : json({ error: "Ontrac could not complete the request. Check the database and SnapTrade setup, then retry." }, 503);
}

export async function GET(request: NextRequest) {
  try {
    const config = configuration();
    if (!config) {
      if (!["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname)) {
        throw new Problem(503, "SnapTrade is not configured.");
      }
      return json({ status: "sample", draft: null });
    }
    const session = await findSession(config, cookieDigest(request.cookies.get(sessionCookie)?.value));
    return json(await sessionView(config, session));
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const config = configuration();
    if (!config) throw new Problem(503, "SnapTrade is not configured.");
    if (request.headers.get("origin") !== config.origin) throw new Problem(403, "Open Ontrac at its configured address.");
    if (!request.headers.get("content-type")?.startsWith("application/json")) throw new Problem(415, "Expected JSON.");
    const body = await request.text();
    if (body.length > 32_768) throw new Problem(413, "The request is too large.");
    let data: unknown;
    try { data = JSON.parse(body); } catch { throw new Problem(400, "Invalid request."); }
    const parsed = actionSchema.safeParse(data);
    if (!parsed.success) throw new Problem(400, "Check the answers or account selection and try again.");
    const action = parsed.data;
    const session = await findSession(config, cookieDigest(request.cookies.get(sessionCookie)?.value));

    if (action.action === "connect") {
      const nonce = randomSecret();
      const flow = await authorizationUrl(config, nonce);
      const cookie = await saveAttempt(config, session, flow.state, {
        nonce, codeVerifier: flow.codeVerifier, draft: session?.userId ? null : action.draft,
      });
      const response = json({ url: flow.url });
      if (cookie) response.cookies.set(sessionCookie, cookie, { secure: true, httpOnly: true, sameSite: "lax", path: "/", maxAge: guestSeconds });
      return response;
    }

    if (!session?.userId) throw new Problem(401, "Connect SnapTrade to continue.");
    const owner = { digest: session.digest, userId: session.userId };
    switch (action.action) {
      case "accounts": return json({ accounts: await refreshAccounts(config, owner) });
      case "save": return json({ draft: await updateDraft(config, owner, action.draftId, action.revision, action.draft) });
      case "compare": return json(await selectedPortfolio(config, owner, {
        ...action, accountIds: [...new Set(action.accountIds)],
      }));
      case "save-analysis": return json(await saveAnalysis(config, owner, action), 201);
      case "list-analyses": return json(await listAnalyses(config, owner, action.after));
      case "open-analysis": return json(await openAnalysis(config, owner, action.id));
      case "delete-analysis": return json(await deleteAnalysis(config, owner, action.id));
      case "new-draft": return json({ draft: await beginDraft(config, owner, action, action.from) }, 201);
      case "disconnect": {
        await disconnect(config, owner);
        return json(await sessionView(config, owner));
      }
      case "sign-out": {
        await signOut(config, owner);
        const response = json({ status: "disconnected" });
        response.cookies.set(sessionCookie, "", { secure: true, httpOnly: true, sameSite: "lax", path: "/", maxAge: 0 });
        return response;
      }
    }
  } catch (error) {
    return errorResponse(error);
  }
}

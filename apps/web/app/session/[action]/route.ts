import { cookies } from "next/headers";
import type { NextRequest } from "next/server";

/**
 * Holds the refresh token in an httpOnly cookie, so page scripts never see it. The browser keeps only the
 * 15-minute access token, in memory. Everything else goes straight to the API with that access token.
 */
const API = process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";
const COOKIE = "elora_refresh";
const SIGN_IN: Record<string, string> = { demo: "demo", login: "login", "login-code": "login/code", verify: "verify", recover: "recover" };

const problem = (status: number, code: string, message: string) => Response.json({ error: { code, message, details: {} } }, { status });

export async function POST(req: NextRequest, ctx: { params: Promise<{ action: string }> }) {
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).host !== (req.headers.get("x-forwarded-host") ?? req.headers.get("host")))
    return problem(403, "bad_origin", "That request came from somewhere else.");
  const { action } = await ctx.params;
  const jar = await cookies();
  const secure = (req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol).startsWith("https");
  const cookie = { httpOnly: true, sameSite: "strict" as const, secure, path: "/session" };
  const call = (path: string, body: unknown, token?: string | null) =>
    fetch(`${API}/api/v1/auth/${path}`, {
      method: "POST", cache: "no-store", body: JSON.stringify(body),
      headers: {
        "content-type": "application/json", "user-agent": req.headers.get("user-agent") ?? "",
        "x-forwarded-for": req.headers.get("x-forwarded-for") ?? "", ...(token ? { authorization: token } : {}),
      },
    }).catch(() => problem(503, "api_unreachable", "Elora isn't responding right now. Try again in a moment."));

  if (action === "logout") {
    await call("logout", {}, req.headers.get("authorization"));
    jar.delete({ name: COOKIE, path: "/session" });
    return Response.json({ ok: true });
  }
  let res: Response;
  if (action === "refresh") {
    const refresh_token = jar.get(COOKIE)?.value;
    if (!refresh_token) return problem(401, "signed_out", "Sign in to continue.");
    res = await call("refresh", { refresh_token });
    // The cookie stays on a 401: this request may carry an old one while another tab has just stored a good one.
  } else if (SIGN_IN[action]) {
    res = await call(SIGN_IN[action], await req.json().catch(() => ({})));
  } else return problem(404, "not_found", "Not found");
  if (!res.ok) return new Response(await res.text(), { status: res.status, headers: { "content-type": "application/json" } });
  const t = await res.json();
  jar.set(COOKIE, t.refresh_token, { ...cookie, maxAge: 30 * 24 * 3600 });
  return Response.json({ access_token: t.access_token, expires_in: t.expires_in, user_id: t.user_id });
}

import { createRemoteJWKSet, jwtVerify } from "jose";
import type { D1Database } from "@cloudflare/workers-types";
export type Env = {
  DB: D1Database;
  INITIAL_PROFILE: string;
  SITE_URL: string;
  API_ORIGIN: string;
  GOOGLE_ID: string;
  GOOGLE_SECRET: string;
  OWNER_SUB: string;
  SYNC_HASH: string;
  VAPID_PUBLIC: string;
  VAPID_PRIVATE: string;
  VAPID_SUBJECT: string;
  LIMIT: { limit: (o: { key: string }) => Promise<{ success: boolean }> };
};
export class Problem extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}
export async function hash(value: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(bytes), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
const random = () => crypto.randomUUID() + crypto.randomUUID();
const jwks = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);
const redirect = (to: string, cookie: string) =>
  new Response(null, {
    status: 303,
    headers: {
      Location: to,
      "Set-Cookie": cookie,
      "Referrer-Policy": "no-referrer",
      "Cache-Control": "no-store",
    },
  });
async function issue(e: Env, kind: string, value: string, ttl: number) {
  const raw = random();
  await e.DB.prepare("INSERT INTO auth VALUES(?,?,?,?)")
    .bind(await hash(raw), kind, value, Date.now() + ttl)
    .run();
  return raw;
}
async function consume(e: Env, key: string, kind: string) {
  const value = await e.DB.prepare(
    "DELETE FROM auth WHERE id=? AND kind=? AND expires>? RETURNING value",
  )
    .bind(await hash(key), kind, Date.now())
    .first<string>("value");
  if (!value) throw new Problem("Invalid or expired sign-in.", 401);
  return value;
}
export async function login(req: Request, e: Env) {
  const url = new URL(req.url),
    args = url.searchParams,
    redirect_uri = e.API_ORIGIN + "/callback";
  const cookie = "__Host-tracker=";
  if (url.pathname === "/login") {
    const challenge = args.get("challenge") ?? "";
    if (!/^[a-f0-9]{64}$/.test(challenge))
      throw new Problem("Invalid challenge");
    const nonce = random(),
      browser = random();
    const state = await issue(
      e,
      "state",
      JSON.stringify({ nonce, challenge, browser }),
      600000,
    );
    const query = new URLSearchParams({
      client_id: e.GOOGLE_ID,
      redirect_uri,
      response_type: "code",
      scope: "openid",
      nonce,
      state,
      prompt: "select_account",
    });
    return redirect(
      "https://accounts.google.com/o/oauth2/v2/auth?" + query,
      cookie +
        browser +
        "; Max-Age=600; HttpOnly; Secure; SameSite=Lax; Path=/",
    );
  }
  const { nonce, browser, challenge } = JSON.parse(
    await consume(e, args.get("state") ?? "", "state"),
  );
  if (
    !req.headers
      .get("cookie")
      ?.split(/;\s*/)
      .includes(cookie + browser)
  )
    throw new Problem("Sign-in origin mismatch", 401);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      code: args.get("code") ?? "",
      client_id: e.GOOGLE_ID,
      client_secret: e.GOOGLE_SECRET,
      redirect_uri,
      grant_type: "authorization_code",
    }),
  });
  if (!response.ok) throw new Problem("Google sign-in failed.", 401);
  const { id_token } = (await response.json()) as { id_token: string };
  const { payload } = await jwtVerify(id_token, jwks, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: e.GOOGLE_ID,
    algorithms: ["RS256"],
    requiredClaims: ["exp", "iat", "nonce", "sub"],
  });
  if (
    payload.nonce !== nonce ||
    payload.sub !== e.OWNER_SUB ||
    (payload.azp && payload.azp !== e.GOOGLE_ID)
  )
    throw new Problem("Account not allowed.", 403);
  return redirect(
    e.SITE_URL + "#ticket=" + (await issue(e, "ticket", challenge, 90000)),
    cookie + "; Max-Age=0; HttpOnly; Secure; SameSite=Lax; Path=/",
  );
}
export async function exchange(e: Env, ticket: string, key: string) {
  if ((await consume(e, ticket, "ticket")) !== (await hash(key)))
    throw new Problem("Sign-in verification failed.", 401);
  return { token: await issue(e, "session", "owner", 8 * 3600000) };
}
export async function authorize(e: Env, r: Request) {
  const bearer = r.headers.get("Authorization");
  if (!bearer?.startsWith("Bearer ") || bearer.length > 256)
    throw new Problem("Sign in required.", 401);
  const digest = await hash(bearer.slice(7));
  if (digest === e.SYNC_HASH && !r.headers.has("origin")) return "sync";
  if (
    !r.headers.has("origin") ||
    !(await e.DB.prepare(
      "SELECT 1 FROM auth WHERE id=? AND kind='session' AND expires>?",
    )
      .bind(digest, Date.now())
      .first())
  )
    throw new Problem("Sign in required.", 401);
  return "owner";
}

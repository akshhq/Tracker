import { z } from "zod";
import { Problem, login, authorize, exchange, hash, type Env } from "./auth";
import { snapshot, mutate, acknowledge, configure } from "./repository";
import { edit, preferences } from "./schema";
import { notifications, cron } from "./push";
import { planner } from "./planner";
import { plannerLimit } from "../core/ambitious";
export async function route(
  e: Env,
  path: string,
  data: unknown,
  scope: "owner" | "sync",
  r: Request,
) {
  const db = e.DB;
  if (
    (scope === "sync" &&
      !["/state", "/task", "/ack", "/synced"].includes(path)) ||
    (scope !== "sync" && ["/ack", "/synced"].includes(path))
  )
    throw new Problem("Forbidden", 403);
  if (path === "/planner") return planner(db, r.method, data);
  if (path === "/state" && r.method === "GET") {
    const { tasks, settings, synced, topicGoals } = await snapshot(
      db,
      scope === "owner",
    );
    if (scope === "sync")
      return {
        tasks,
        groups: settings.groups,
        projects: settings.projects,
        synced,
      };
    const notices = await db
      .prepare(
        "SELECT id,kind,task,due,seen,state FROM events WHERE due<=? ORDER BY due DESC LIMIT 60",
      )
      .bind(Date.now())
      .all();
    return {
      tasks,
      settings,
      synced,
      topicGoals,
      notices: notices.results,
      vapid: e.VAPID_PUBLIC || "",
    };
  }
  if (r.method !== "POST") throw new Problem("Method", 405);
  switch (path) {
    case "/task": {
      const input = edit.parse(data);
      if (scope === "sync" && input.action)
        throw new Problem("This action requires the owner.", 403);
      return mutate(db, input);
    }
    case "/ack": {
      const { id, rev } = z
        .strictObject({ id: z.uuid(), rev: z.int().positive() })
        .parse(data);
      await acknowledge(db, id, rev);
      break;
    }
    case "/synced":
      await db
        .prepare("UPDATE system SET synced=? WHERE id=1")
        .bind(Date.now())
        .run();
      break;
    case "/settings":
      return configure(db, preferences.parse(data));
    case "/logout":
      await db
        .prepare("DELETE FROM auth WHERE id=? AND kind='session'")
        .bind(await hash(r.headers.get("authorization")?.slice(7) ?? ""))
        .run();
      break;
    default:
      return notifications(e, path, data);
  }
  return { ok: true };
}
export async function parse(r: Request) {
  if (r.method !== "POST") return;
  const limit =
    new URL(r.url).pathname === "/planner" ? plannerLimit + 256 : 64000;
  if (
    r.headers.get("content-type") !== "application/json" ||
    Number(r.headers.get("content-length") ?? Infinity) > limit
  )
    throw new Problem("Expected JSON within the request size limit.", 413);
  try {
    return await r.json();
  } catch {
    throw new Problem("Invalid JSON");
  }
}
export const headers = {
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Cache-Control": "no-store",
  Vary: "Origin",
  "X-Content-Type-Options": "nosniff",
};
export function failure(err: unknown, h: HeadersInit) {
  const p =
    err instanceof Problem
      ? err
      : err instanceof z.ZodError
        ? new Problem(
            "Check " + err.issues.map((i) => i.path.join(".")).join(", "),
          )
        : new Problem("Service unavailable.", 503);
  return Response.json({ error: p.message }, { status: p.status, headers: h });
}
async function bootstrap(e: Env) {
  if (await e.DB.prepare("SELECT 1 FROM settings WHERE id=1").first()) return;
  if (!e.INITIAL_PROFILE) throw new Problem("Initial profile missing", 503);
  const settings = preferences.parse(JSON.parse(e.INITIAL_PROFILE));
  await e.DB.prepare("INSERT OR IGNORE INTO settings VALUES(1,?,?)")
    .bind(settings.rev, JSON.stringify(settings))
    .run();
}
export default {
  async fetch(r: Request, e: Env) {
    const h = new Headers(headers);
    try {
      const url = new URL(r.url),
        origin = r.headers.get("origin");
      if (
        !e.GOOGLE_ID ||
        !e.GOOGLE_SECRET ||
        !e.OWNER_SUB ||
        !e.SITE_URL?.startsWith("https://") ||
        url.origin !== e.API_ORIGIN ||
        url.protocol !== "https:"
      )
        throw new Problem("Not configured", 503);
      if (origin && origin !== new URL(e.SITE_URL).origin)
        throw new Problem("Origin denied", 403);
      if (origin) h.set("Access-Control-Allow-Origin", origin);
      if (r.method === "OPTIONS")
        return new Response(null, { status: 204, headers: h });
      if (
        !(
          await e.LIMIT.limit({
            key: r.headers.get("cf-connecting-ip") ?? "unknown",
          })
        ).success
      )
        throw new Problem("Slow down", 429);
      if (r.method === "GET" && ["/login", "/callback"].includes(url.pathname))
        return await login(r, e);
      if (origin && url.pathname === "/exchange") {
        const { key, ticket } = z
          .strictObject({
            key: z.string().length(72),
            ticket: z.string().length(72),
          })
          .parse(await parse(r));
        return Response.json(await exchange(e, ticket, key), { headers: h });
      }
      const scope = await authorize(e, r);
      await bootstrap(e);
      return Response.json(
        await route(e, url.pathname, await parse(r), scope, r),
        { headers: h },
      );
    } catch (err) {
      return failure(err, h);
    }
  },
  async scheduled(_: unknown, e: Env) {
    await bootstrap(e);
    await cron(e, Date.now());
  },
};

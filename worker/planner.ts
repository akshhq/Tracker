import type { D1Database } from "@cloudflare/workers-types";
import { plannerUpdate, plannerLimit } from "../core/ambitious";
import { Problem } from "./auth";

export async function planner(db: D1Database, method: string, input: unknown) {
  const select = db.prepare("SELECT rev,mutation,body FROM planner WHERE id=1");
  if (method === "GET") {
    const row = await select.first<{
      rev: number;
      mutation: string | null;
      body: string | null;
    }>();
    if (!row) throw new Problem("Planner unavailable", 503);
    return {
      rev: row.rev,
      mutation: row.mutation,
      data: row.body ? JSON.parse(row.body) : null,
    };
  }
  if (method !== "POST") throw new Problem("Method", 405);
  const parsed = plannerUpdate.safeParse(input);
  if (!parsed.success) throw new Problem("Invalid planner data.");
  const { rev, mutation, data } = parsed.data;
  const body = JSON.stringify(data);
  if (new TextEncoder().encode(body).length > plannerLimit)
    throw new Problem("Planner size limit reached. Export a backup.", 413);
  // The conditional write and receipt share a transaction. An identical retry
  // after a lost response returns the first receipt without advancing twice.
  const [, receipt] = await db.batch([
    db
      .prepare(
        "UPDATE planner SET body=?, mutation=?,rev=rev+1 WHERE id=1 AND rev=? AND mutation IS NOT ?",
      )
      .bind(body, mutation, rev, mutation),
    db
      .prepare(
        "SELECT rev FROM planner WHERE id=1 AND rev=? AND mutation=? AND body=?",
      )
      .bind(rev + 1, mutation, body),
  ]);
  if (!receipt.results.length)
    throw new Problem("Planner changed on another device.", 409);
  return { rev: rev + 1, mutation };
}

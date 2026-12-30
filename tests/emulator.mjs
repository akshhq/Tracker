import { Miniflare, Response, convertV4MiniflareOptions } from "miniflare";
import { generateKeyPair, exportJWK, SignJWT } from "jose";
import { readFileSync } from "node:fs";
import { createECDH, createHash, randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { defaults } from "../worker/defaults.ts";
const { privateKey, publicKey } = await generateKeyPair("RS256");
const origin = "https://app.invalid",
  api = "https://api.invalid";
const challenge = (v) => createHash("sha256").update(v).digest("hex");
const secret = crypto.randomUUID(),
  verifier = secret + crypto.randomUUID();
const vapid = createECDH("prime256v1");
const vapidPublic = vapid.generateKeys().toString("base64url");
let pushRequests = 0;
let nonce = "",
  subject = "owner";
const fake = async (req) => {
  const url = new URL(req.url);
  if (req.url === "https://fcm.googleapis.com/fake") {
    assert.equal(req.method, "POST");
    assert.match(req.headers.get("authorization"), /^vapid /);
    assert.equal(req.headers.get("content-encoding"), "aes128gcm");
    pushRequests++;
    return new Response(null, { status: 201 });
  }
  if (url.hostname === "oauth2.googleapis.com") {
    const token = await new SignJWT({ nonce })
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .setSubject(subject)
      .setAudience("client")
      .setIssuer("https://accounts.google.com")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(privateKey);
    return Response.json({ id_token: token });
  }
  if (url.hostname === "www.googleapis.com")
    return Response.json({
      keys: [
        {
          ...(await exportJWK(publicKey)),
          kid: "test",
          alg: "RS256",
          use: "sig",
        },
      ],
    });
  throw Error("No network access");
};
const mf = new Miniflare(
  convertV4MiniflareOptions({
    modules: true,
    scriptPath: "output/worker/index.js",
    compatibilityDate: "2026-01-01",
    host: "127.0.0.1",
    d1Databases: ["DB"],
    ratelimits: {
      LIMIT: { namespace_id: "1001", simple: { limit: 60, period: 60 } },
    },
    bindings: {
      API_ORIGIN: api,
      SITE_URL: origin + "/planner/",
      OWNER_SUB: "owner",
      GOOGLE_ID: "client",
      GOOGLE_SECRET: "fake",
      SYNC_HASH: challenge(secret),
      INITIAL_PROFILE: JSON.stringify({ ...defaults(), wake: 0, sleep: 1439 }),
      VAPID_PUBLIC: vapidPublic,
      VAPID_PRIVATE: vapid.getPrivateKey().toString("base64url"),
      VAPID_SUBJECT: "mailto:example@example.invalid",
    },
    outboundService: fake,
  }),
);
try {
  const db = await mf.getD1Database("DB");
  for (const sql of (
    readFileSync("migrations/0001.sql", "utf8").trim() +
    "\n" +
    readFileSync("migrations/0002.sql", "utf8").trim() +
    "\n" +
    readFileSync("migrations/0003.sql", "utf8")
  )
    .trim()
    .split(/;\r?\n/))
    await db.prepare(sql).run();
  const fetchLocal = (path, headers = {}, body) =>
    mf.dispatchFetch(api + path, {
      redirect: "manual",
      method: body ? "POST" : "GET",
      headers: {
        ...headers,
        ...(body && { "content-type": "application/json" }),
      },
      body: body && JSON.stringify(body),
    });
  async function signIn() {
    const res = await fetchLocal("/login?challenge=" + challenge(verifier));
    assert.equal(res.status, 303);
    const cookie = res.headers.get("set-cookie").split(";")[0];
    const params = new URL(res.headers.get("location")).searchParams;
    nonce = params.get("nonce");
    return fetchLocal("/callback?code=local&state=" + params.get("state"), {
      cookie,
    });
  }
  subject = "other";
  assert.equal((await signIn()).status, 403);
  subject = "owner";
  const cb = await signIn();
  assert.equal(cb.status, 303);
  const ticket = cb.headers.get("location").split("#ticket=")[1];
  const grant = await fetchLocal(
    "/exchange",
    { origin },
    { ticket, key: verifier },
  );
  assert.equal(grant.status, 200);
  assert.equal(
    (await fetchLocal("/exchange", { origin }, { ticket, key: verifier }))
      .status,
    401,
  );
  const owner = {
    origin,
    Authorization: "Bearer " + (await grant.json()).token,
  };
  const sync = { Authorization: "Bearer " + secret };
  assert.equal((await fetchLocal("/planner", sync)).status, 403);
  assert.equal((await fetchLocal("/planner", sync, {})).status, 403);
  assert.deepEqual(await (await fetchLocal("/planner", owner)).json(), {
    rev: 0,
    mutation: null,
    data: null,
  });
  assert.equal((await fetchLocal("/planner", owner, { data: {} })).status, 400);
  await db
    .prepare("INSERT INTO topic_goals(id,name,label) VALUES(?,?,?)")
    .bind(crypto.randomUUID(), "Preparation", "Workshop")
    .run();
  const id = crypto.randomUUID();
  const create = await fetchLocal("/task", owner, {
    id,
    rev: 0,
    mutation: crypto.randomUUID(),
    changes: {
      title: "Local emulation",
      labels: ["Workshop"],
      subtasks: [{ title: "Practice", done: true }],
    },
  });
  assert.equal(create.status, 200);
  const state = await fetchLocal("/state", sync);
  const mirror = await state.json();
  assert.equal(mirror.tasks[0].title, "Local emulation");
  assert.equal("topicGoals" in mirror, false);
  const finish = await fetchLocal("/task", owner, {
    id,
    rev: 1,
    mutation: crypto.randomUUID(),
    changes: { status: "completed" },
  });
  assert.equal(finish.status, 200);
  const undo = {
    id,
    rev: 2,
    action: "reopen",
    mutation: crypto.randomUUID(),
    changes: {},
  };
  assert.equal((await fetchLocal("/task", sync, undo)).status, 403);
  const reopened = await fetchLocal("/task", owner, undo);
  assert.equal(reopened.status, 200);
  assert.equal((await reopened.json()).status, "pending");
  assert.equal((await fetchLocal("/ack", sync, { id, rev: 2 })).status, 409);
  assert.equal(
    (
      await fetchLocal("/task", owner, {
        id,
        rev: 3,
        mutation: crypto.randomUUID(),
        changes: { status: "completed" },
      })
    ).status,
    200,
  );
  assert.equal((await fetchLocal("/ack", sync, { id, rev: 4 })).status, 200);
  assert.equal((await fetchLocal("/ack", sync, { id, rev: 4 })).status, 200);
  const afterAck = await (await fetchLocal("/state", owner)).json();
  assert.equal(afterAck.topicGoals[0].checked, 1);
  assert.equal(afterAck.topicGoals[0].topics, 1);
  assert.equal(afterAck.topicGoals[0].rev, 1);
  assert.equal((await fetchLocal("/task", owner, undo)).status, 410);
  const subscribed = await fetchLocal("/subscribe", owner, {
    endpoint: "https://fcm.googleapis.com/fake",
    keys: {
      p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
      auth: randomBytes(16).toString("base64url"),
    },
  });
  assert.equal(subscribed.status, 200);
  const test = await fetchLocal("/test", owner, {});
  if (test.status === 400) {
    assert.equal(
      (await test.json()).error,
      "Test queued until quiet hours end.",
    );
  } else {
    assert.equal(test.status, 200);
    assert.equal(pushRequests, 1, "Worker must reach the mock push provider");
    assert.equal(
      await db.prepare("SELECT code FROM delivery").first("code"),
      201,
    );
  }
  assert.equal((await fetchLocal("/logout", owner, {})).status, 200);
  assert.equal((await fetchLocal("/state", owner)).status, 401);
  console.log(
    "Miniflare D1, signed OIDC fixture, owner rejection, replay, task lifecycle and revocation passed.",
  );
} finally {
  await mf.dispose();
}

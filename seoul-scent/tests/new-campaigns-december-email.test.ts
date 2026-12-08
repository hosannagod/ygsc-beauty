import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, hashPassword } from "../src/seoul/db.js";
import { createApp } from "../src/seoul/app.js";
import { emailWorker } from "../src/seoul/email.js";

test("December campaign email splits active creators across two days and includes its image", async () => {
  const keys = ["EMAIL_PROVIDER", "EMAIL_FROM", "BREVO_API_KEY", "APP_ORIGIN", "EMAIL_DAILY_LIMIT"] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const originalNow = Date.now;
  const db = openDb(":memory:");
  try {
    Object.assign(process.env, {
      EMAIL_PROVIDER: "brevo", EMAIL_FROM: "notifications@example.com",
      BREVO_API_KEY: "test-key", APP_ORIGIN: "https://example.com", EMAIL_DAILY_LIMIT: "300",
    });
    Date.now = () => Date.parse("2026-12-08T08:00:00Z");
    const password = "Test-password-123!";
    for (const [email, accountRole] of [["hosannagod@gmail.com", "admin"], ["brand@example.com", "brand"]])
      db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES(?,?,?,?)")
        .run(email, "Test User", accountRole, hashPassword(password));
    for (let i = 1; i <= 5; i++)
      db.prepare("INSERT INTO users(email,name,role,password_hash,suspended_at) VALUES(?,?,?,?,?)")
        .run(`creator${i}@example.com`, `Creator ${i}`, "influencer", hashPassword(password), i === 5 ? 1 : 0);
    db.prepare("INSERT INTO blocked_emails(email,created_at,actor_id) VALUES('creator4@example.com',0,1)").run();
    for (const [id, date, draft] of [[64, "2026-12-20", 0], [63, "2026-12-18", 0], [56, "2026-12-15", 1]] as const)
      db.prepare(`INSERT INTO campaigns(id,brand_id,title,product,description,guidelines,capacity,pay_type,recruit_date,draft_date,final_date,recruit_start,recruit_due,draft_due,final_due,is_draft,status)
        VALUES(?,2,'Campaign','Product','Description','Guidelines',30,'gifted',?,'','',0,?,0,0,?,'recruiting')`)
        .run(id, date, Date.parse(`${date}T23:00:00+09:00`), draft);
    const app = createApp(db);
    const login = await app.request("/api/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "hosannagod@gmail.com", password }),
    });
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    const post = (payload: object) => app.request("/api/work/admin/new-campaigns-december-email", {
      method: "POST", headers: { Cookie: cookie, "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    const previewResponse = await post({});
    assert.equal(previewResponse.status, 200);
    const preview = await previewResponse.json() as any;
    assert.equal(preview.count, 3);
    assert.deepEqual(preview.batches, [2, 1]);
    assert.deepEqual(preview.campaigns, [64, 63]);
    assert.match(preview.body, /LUREN Renew Active/);
    assert.match(preview.body, /ARIRAQUE Wrinkle Mugwort Cream/);
    assert.doesNotMatch(preview.body, /SINSURU/);
    assert.equal((await post({ dry_run: false, expected_count: 3, expected_campaign_ids: [64] })).status, 409);
    const queued = await post({ dry_run: false, expected_count: 3, expected_campaign_ids: preview.campaigns });
    assert.equal(queued.status, 200, await queued.clone().text());
    const rows = db.prepare("SELECT next_attempt FROM broadcast_email_outbox ORDER BY user_id").all() as any[];
    assert.deepEqual(rows.map((row) => row.next_attempt), [preview.schedule[0], preview.schedule[0], preview.schedule[1]]);
    assert.equal((await post({ dry_run: false, expected_count: 3, expected_campaign_ids: preview.campaigns })).status, 409);
    const sent: any[] = [];
    const worker = emailWorker(db, process.env, (async (_url, options) => {
      sent.push(JSON.parse(String(options?.body)));
      return Response.json({ messageId: "accepted" }, { status: 201 });
    }) as typeof fetch);
    await worker(preview.schedule[0]);
    assert.equal(sent.length, 1);
    assert.match(sent[0].htmlContent, /seoul-scent-new-campaigns-dec-2026\.jpg/);
    assert.match(sent[0].htmlContent, /Explore campaigns/);
  } finally {
    Date.now = originalNow;
    for (const key of keys) previous[key] === undefined ? delete process.env[key] : process.env[key] = previous[key];
    db.close();
  }
});

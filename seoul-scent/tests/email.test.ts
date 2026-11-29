import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDb, hashPassword } from "../src/seoul/db.js";
import { createApp } from "../src/seoul/app.js";
import {
  emailConfig,
  emailWorker,
  emailStatus,
  queueSelectionEmail,
  queueBrandCampaignClosedEmail,
  queueBrandSelectionReminderEmail,
  queueBrandCampaignShippingEmail,
} from "../src/seoul/email.js";

const env = {
  EMAIL_PROVIDER: "brevo",
  EMAIL_FROM: "notifications@example.com",
  EMAIL_REPLY_TO: "reply@gmail.com",
  BREVO_API_KEY: "test-secret-never-sent",
  APP_ORIGIN: "https://seoul-scent.onrender.com",
  EMAIL_DAILY_LIMIT: "100",
};
function fixture() {
  const db = openDb(":memory:");
  db.prepare(
    "INSERT INTO users(id,email,name,role,password_hash) VALUES(1,'brand@example.com','Brand','brand','unused'),(2,'creator@example.com','Jane','influencer','unused')",
  ).run();
  db.prepare(
    `INSERT INTO campaigns(id,brand_id,title,title_en,product,description,guidelines,capacity,pay_type,recruit_date,draft_date,final_date,recruit_due,draft_due,final_due)
    VALUES(1,1,'테스트 캠페인','Test campaign','Product','Description','Guidelines',2,'gifted','2099-01-01','2099-01-03','2099-01-05',1,2,3)`,
  ).run();
  db.prepare(
    "INSERT INTO applications(id,campaign_id,influencer_id,consent_at,phone,address,status) VALUES(1,1,2,1,'','','selected')",
  ).run();
  return db;
}
test("admin can inspect one brand selection notice without sending a duplicate", async () => {
  const db = fixture();
  try {
    const password = "Test-password-123!";
    db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES(?,?,?,?)")
      .run("admin@example.com", "Admin", "admin", hashPassword(password));
    db.prepare("UPDATE users SET password_hash=? WHERE id=1").run(hashPassword(password));
    db.prepare("UPDATE campaigns SET status='closed' WHERE id=1").run();
    assert.equal(queueBrandCampaignClosedEmail(db, 1, env), true);
    const app = createApp(db);
    const login = async (email: string) => {
      const response = await app.request("/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      return response.headers.get("set-cookie")!.split(";")[0];
    };
    const headers = { Cookie: await login("admin@example.com") };
    const url = "/api/work/admin/campaigns/1/brand-selection-email";
    const status = await app.request(url, { headers });
    assert.equal(status.status, 200);
    assert.equal((await status.json() as any).email.recipient, "brand@example.com");
    const duplicate = await app.request(url, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: "{}" });
    assert.equal(duplicate.status, 200);
    assert.equal((await duplicate.json() as any).queued, false);
    assert.equal((db.prepare("SELECT COUNT(*) n FROM email_outbox WHERE event_key='brand_campaign_closed:1'").get() as any).n, 1);
    assert.equal((await app.request(url, { headers: { Cookie: await login("brand@example.com") } })).status, 403);
  } finally {
    db.close();
  }
});
test("selection email is opt-in, unique, and rolls back with the selection transaction", () => {
  const db = fixture();
  queueSelectionEmail(db, 1, {});
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM email_outbox").get() as any).n,
    0,
  );
  assert.throws(() =>
    db.transaction(() => {
      queueSelectionEmail(db, 1, env);
      throw new Error("rollback");
    })(),
  );
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM email_outbox").get() as any).n,
    0,
  );
  queueSelectionEmail(db, 1, env);
  queueSelectionEmail(db, 1, env);
  const queued = db.prepare("SELECT body FROM email_outbox WHERE application_id=1").get() as { body: string };
  assert.match(queued.body, /within 3 days of selection/);
  assert.match(queued.body, /선정 후 3일/);
  assert.equal(
    (db.prepare("SELECT COUNT(*) AS n FROM email_outbox").get() as any).n,
    1,
  );
  db.close();
});
test("brand receives one selection notice and one shipping summary per campaign", async () => {
  const db = fixture();
  try {
    const start = 1_000_000;
    assert.equal(queueBrandCampaignClosedEmail(db, 1, env, start), false);
    db.prepare("UPDATE campaigns SET status='closed' WHERE id=1").run();
    assert.equal(queueBrandCampaignClosedEmail(db, 1, env, start), true);
    assert.equal(queueBrandCampaignClosedEmail(db, 1, env, start), false);
    db.prepare("UPDATE applications SET participation_due=?,participation_confirmed_at=?,address='Test shipping address' WHERE id=1")
      .run(start + 259200000, start + 1000);
    assert.equal(queueBrandCampaignShippingEmail(db, 1, env, start + 259200000 - 1), false);
    assert.equal(queueBrandCampaignShippingEmail(db, 1, env, start + 259200000), true);
    assert.equal(queueBrandCampaignShippingEmail(db, 1, env, start + 259200000), false);
    const rows = db.prepare("SELECT event_key,recipient,body FROM email_outbox WHERE event_key LIKE 'brand_campaign_%' ORDER BY id").all() as {event_key:string;recipient:string;body:string}[];
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map(row => row.event_key), ['brand_campaign_closed:1','brand_campaign_shipping:1']);
    assert.ok(rows.every(row => row.recipient === 'brand@example.com'));
    assert.match(rows[1].body, /배송 가능한 확인 완료자는 1명/);
    assert.ok(!rows[1].body.includes('Test shipping address'));
    const sent: { textContent: string; htmlContent: string }[] = [];
    const worker = emailWorker(db, env, (async (_url, options) => {
      const message = JSON.parse(String(options?.body));
      sent.push(message);
      return Response.json({ messageId: `accepted-${sent.length}` }, { status: 201 });
    }) as typeof fetch);
    await worker(start + 259200000);
    await worker(start + 259200000 + 1);
    await worker(start + 259200000 + 2);
    assert.equal(sent.length, 2);
    assert.ok(sent.every(body => body.textContent.includes('https://seoul-scent.onrender.com/campaigns/1')));
    assert.ok(sent.every(body => body.htmlContent.includes('Review campaign / 캠페인 확인하기')));
    assert.ok(sent.every(body => !body.htmlContent.includes('캠페인 관리:')));
    assert.ok(sent.every(body => body.htmlContent.split('https://seoul-scent.onrender.com/campaigns/1').length === 2));
  } finally {
    db.close();
  }
});
test("an explicit brand selection reminder is sent at most once after the first notice", () => {
  const db = fixture();
  try {
    db.prepare("UPDATE campaigns SET status='closed' WHERE id=1").run();
    db.prepare("UPDATE applications SET status='applied' WHERE id=1").run();
    assert.equal(queueBrandSelectionReminderEmail(db, 1, env), false);
    assert.equal(queueBrandCampaignClosedEmail(db, 1, env), true);
    assert.equal(queueBrandSelectionReminderEmail(db, 1, env), false);
    db.prepare("UPDATE email_outbox SET status='sent',sent_at=? WHERE event_key='brand_campaign_closed:1'").run(Date.now());
    assert.equal(queueBrandSelectionReminderEmail(db, 1, env), true);
    assert.equal(queueBrandSelectionReminderEmail(db, 1, env), false);
    const reminder = db.prepare("SELECT recipient,subject,body FROM email_outbox WHERE event_key='brand_campaign_reminder:1'").get() as any;
    assert.equal(reminder.recipient, "brand@example.com");
    assert.match(reminder.subject, /선정 요청 리마인드/);
    assert.match(reminder.body, /3 days/);
    assert.match(reminder.body, /배송 안내 메일/);
    assert.equal((db.prepare("SELECT COUNT(*) n FROM email_outbox WHERE event_key='brand_campaign_reminder:1'").get() as any).n, 1);
  } finally {
    db.close();
  }
});
test("startup cancels unsent per-creator brand shipping emails from the old flow", () => {
  const dir = mkdtempSync(join(tmpdir(), "seoul-brand-mail-"));
  try {
    let db = openDb(join(dir, "mail.sqlite"));
    db.prepare("INSERT INTO users(id,email,name,role,password_hash) VALUES(1,'brand@example.com','Brand','brand','unused'),(2,'creator@example.com','Jane','influencer','unused')").run();
    db.prepare(`INSERT INTO campaigns(id,brand_id,title,product,description,guidelines,capacity,pay_type,recruit_date,draft_date,final_date,recruit_due,draft_due,final_due)
      VALUES(1,1,'Test','Product','Description','Guidelines',1,'gifted','2099-01-01','2099-01-03','2099-01-05',1,2,3)`).run();
    db.prepare("INSERT INTO applications(id,campaign_id,influencer_id,consent_at,phone,address) VALUES(1,1,2,1,'','')").run();
    db.prepare(`INSERT INTO email_outbox(application_id,event_key,recipient,subject,body,next_attempt,created_at)
      VALUES(1,'brand_shipping_ready:1','brand@example.com','Old','Old',1,1)`).run();
    db.prepare("DELETE FROM schema_version WHERE version=17").run();
    db.close();
    db = openDb(join(dir, "mail.sqlite"));
    const oldMail = db.prepare("SELECT status,last_error FROM email_outbox WHERE event_key='brand_shipping_ready:1'").get() as any;
    assert.deepEqual(oldMail, {status: "failed", last_error: "replaced_by_campaign_summary"});
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("queued email is cancelled if its recipient is suppressed before delivery", async () => {
  const db = fixture();
  try {
    queueSelectionEmail(db, 1, env, 1000);
    db.prepare("INSERT INTO blocked_emails(email,created_at,actor_id) VALUES('creator@example.com',1001,1)").run();
    let sent = 0;
    const worker = emailWorker(db, env, (async () => {
      sent++;
      return Response.json({messageId: 'unexpected'}, {status: 201});
    }) as typeof fetch);
    await worker(1001);
    assert.equal(sent, 0);
    assert.deepEqual(db.prepare("SELECT status,last_error FROM email_outbox WHERE application_id=1").get(),
      {status: 'failed', last_error: 'recipient_suppressed'});
  } finally {
    db.close();
  }
});
test("Brevo receives bilingual text, authenticated URL, reply-to and no shipping details; no resend on success", async () => {
  const db = fixture();
  queueSelectionEmail(db, 1, env, 1000);
  let calls = 0;
  const request = (async (url: any, options: any) => {
    calls++;
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    const body = JSON.parse(options.body);
    assert.equal(body.to[0].email, "creator@example.com");
    assert.equal(body.replyTo.email, "reply@gmail.com");
    assert.match(body.textContent, /Test campaign/);
    assert.match(body.textContent, /테스트 캠페인/);
    assert.match(body.textContent, /English\n\nHello Jane,/);
    assert.match(body.textContent, /--------------------\n\n한국어/);
    assert.match(body.textContent, /Check the boxes confirming your participation/);
    assert.match(body.textContent, /기존에 배송지를 등록하셨더라도 이번 캠페인에서 다시 확인해야/);
    assert.match(body.textContent, /콘텐츠 가이드 확인·기한 내 업로드 약속/);
    assert.match(body.textContent, /3 days of selection/);
    assert.match(
      body.textContent,
      /https:\/\/seoul-scent.onrender.com\/applications\/1/,
    );
    assert.match(body.htmlContent, /href="https:\/\/seoul-scent\.onrender\.com\/applications\/1"/);
    assert.match(body.htmlContent, /Open My Campaigns \/ 내 캠페인 열기/);
    assert.equal(body.htmlContent.split("https://seoul-scent.onrender.com/applications/1").length, 2);
    assert.ok(body.htmlContent.indexOf("Open My Campaigns") > body.htmlContent.indexOf("기존에 배송지를"));
    assert.ok(body.htmlContent.indexOf("Open My Campaigns") < body.htmlContent.lastIndexOf("Seoul Scent"));
    return Response.json({ messageId: "accepted-1" }, { status: 201 });
  }) as typeof fetch;
  const worker = emailWorker(db, env, request);
  await worker(1000);
  await worker(2000);
  assert.equal(calls, 1);
  assert.equal((emailStatus(db, env).messages[0] as any).status, "sent");
  assert.ok(!JSON.stringify(emailStatus(db, env)).includes(env.BREVO_API_KEY));
  db.close();
});
test("provider quota failures retry with backoff, cap attempts, redact provider errors", async () => {
  const db = fixture();
  queueSelectionEmail(db, 1, env, 1000);
  let calls = 0;
  const worker = emailWorker(db, env, (async () => {
    calls++;
    return new Response("secret detail", { status: 429 });
  }) as typeof fetch);
  await worker(1000);
  await worker(1001);
  assert.equal(calls, 1);
  for (let i = 0; i < 4; i++) await worker(1000 + (i + 1) * 4_000_000);
  const row = emailStatus(db, env).messages[0] as any;
  assert.equal(calls, 5);
  assert.equal(row.status, "failed");
  assert.equal(row.last_error, "provider_http_429");
  await worker(50_000_000);
  assert.equal(calls, 5);
  db.close();
});
test("rolling daily cap includes retries, missing settings do not send, concurrent runs do not double-send", async () => {
  const db = fixture();
  queueSelectionEmail(db, 1, env, 1000);
  let calls = 0;
  const request = (async () => {
    calls++;
    await new Promise((r) => setTimeout(r, 10));
    return new Response("", { status: 503 });
  }) as typeof fetch;
  const missing = emailWorker(db, { ...env, BREVO_API_KEY: "" }, request);
  await missing(1000);
  assert.equal(calls, 0);
  const limited = emailWorker(db, { ...env, EMAIL_DAILY_LIMIT: "1" }, request);
  await Promise.all([limited(1000), limited(1000)]);
  assert.equal(calls, 1);
  await limited(200_000);
  assert.equal(calls, 1);
  await limited(86402_000);
  assert.equal(calls, 2);
  db.close();
});
test("scheduled broadcast waits for its time, counts toward the daily cap, and suppresses suspended users", async () => {
  const db = fixture();
  try {
    const insert = db.prepare(`INSERT INTO broadcast_email_outbox(user_id,event_key,recipient,subject,body,next_attempt,created_at)
      VALUES(?,?,?,?,?,?,?)`);
    insert.run(2, "november-2026-invitation:2", "creator@example.com", "Invitation", "Campaigns: https://example.com/campaigns?x=1&y=2\n<script>alert(1)</script>", 2000, 1000);
    const sent: { textContent: string; htmlContent: string }[] = [];
    const worker = emailWorker(db, { ...env, EMAIL_DAILY_LIMIT: "1" }, (async (_url, options) => {
      sent.push(JSON.parse(String(options?.body)));
      return Response.json({ messageId: "accepted" }, { status: 201 });
    }) as typeof fetch);
    await worker(1999);
    assert.equal(sent.length, 0);
    await worker(2000);
    assert.equal(sent[0].textContent, "Campaigns: https://example.com/campaigns?x=1&y=2\n<script>alert(1)</script>");
    assert.match(sent[0].htmlContent, /href="https:\/\/example\.com\/campaigns\?x=1&amp;y=2"/);
    assert.match(sent[0].htmlContent, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.equal((db.prepare("SELECT status FROM broadcast_email_outbox WHERE user_id=2").get() as any).status, "sent");
    insert.run(2, "november-2026-invitation:retry", "creator@example.com", "Invitation", "Second", 2001, 1000);
    await worker(2001);
    assert.equal(sent.length, 1);
    db.prepare("UPDATE users SET suspended_at=1 WHERE id=2").run();
    await worker(86_403_000);
    assert.equal((db.prepare("SELECT status FROM broadcast_email_outbox WHERE event_key='november-2026-invitation:retry'").get() as any).status, "failed");
    assert.equal(sent.length, 1);
  } finally { db.close(); }
});
test("campaign broadcast shows one clickable button with a plain-text URL fallback", async () => {
  const db = fixture();
  try {
    const url = "https://seoul-scent.onrender.com/campaigns";
    db.prepare(`INSERT INTO broadcast_email_outbox(user_id,event_key,recipient,subject,body,next_attempt,created_at)
      VALUES(2,'targeted:campaign-preview:2','creator@example.com','New campaigns',?,1000,1000)`)
      .run(`New campaigns are open.\n\n${url}`);
    let message: any;
    await emailWorker(db, env, (async (_url, options) => {
      message = JSON.parse(String(options?.body));
      return Response.json({ messageId: "accepted" }, { status: 201 });
    }) as typeof fetch)(1000);
    assert.equal(message.textContent.split(url).length, 2);
    assert.equal(message.htmlContent.split(url).length, 2);
    assert.match(message.htmlContent, />Explore campaigns<\/a>/);
    assert.ok(!message.htmlContent.includes("캠페인 보기"));
  } finally { db.close(); }
});
test("permanent provider errors stop retries and abandoned sending claims recover after restart", async () => {
  const db = fixture();
  queueSelectionEmail(db, 1, env, 1000);
  db.prepare(
    "UPDATE email_outbox SET status='sending',last_attempt=1000",
  ).run();
  let calls = 0;
  const worker = emailWorker(db, env, (async () => {
    calls++;
    return new Response("bad address", { status: 400 });
  }) as typeof fetch);
  await worker(1001);
  assert.equal(calls, 0);
  await worker(1_000_000);
  assert.equal(calls, 1);
  assert.equal((emailStatus(db, env).messages[0] as any).status, "failed");
  db.close();
});
test("mail config rejects unsafe origins, header injection and invalid daily limits", () => {
  assert.equal(emailConfig(env).configured, true);
  for (const change of [
    { APP_ORIGIN: "http://example.com" },
    { APP_ORIGIN: "https://user:pass@example.com" },
    { EMAIL_FROM: "mail@example.com\r\nBcc: victim@example.com" },
    { EMAIL_DAILY_LIMIT: "0" },
    { EMAIL_REPLY_TO: "not-email" },
  ])
    assert.equal(emailConfig({ ...env, ...change }).configured, false);
});

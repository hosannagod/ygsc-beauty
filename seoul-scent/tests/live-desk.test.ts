import { test } from "node:test";
import assert from "node:assert/strict";
import { openDb, hashPassword } from "../src/seoul/db.js";
import { createApp } from "../src/seoul/app.js";
import { emailWorker } from "../src/seoul/email.js";

test("live desk keeps applicants admin-only and emails selected people once", async () => {
  const db = openDb(":memory:");
  const app = createApp(db);
  const pass = "Test-password-123!";
  for (const [email, role] of [["admin@example.com", "admin"], ["brand@example.com", "brand"], ["creator@example.com", "influencer"]])
    db.prepare("INSERT INTO users(email,name,role,password_hash) VALUES(?,?,?,?)")
      .run(email, role, role, hashPassword(pass));
  const login = async (email: string) => {
    const response = await app.request("/api/login", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password: pass }),
    });
    assert.equal(response.status, 200);
    return response.headers.get("set-cookie")!.split(";")[0];
  };
  const adminCookie = await login("admin@example.com");
  const brandCookie = await login("brand@example.com");
  const creatorCookie = await login("creator@example.com");
  const request = (path: string, method = "GET", data?: unknown, cookie = "") => app.request(path, {
    method, headers: { Cookie: cookie, ...(data ? { "Content-Type": "application/json" } : {}) },
    body: data ? JSON.stringify(data) : undefined,
  });
  assert.equal((await request("/admin/live", "GET", undefined, brandCookie)).status, 403);
  assert.equal((await request("/api/work/admin/live/applicants", "GET", undefined, brandCookie)).status, 403);
  const imported = await request("/api/work/admin/live/applicants/import", "POST", {
    rows: [{ name: "Amara Chen", email: "amara@example.com", phone: "01012345678", source: "google_forms_import", legacy_address: "서울시 테스트로 1" }],
  }, adminCookie);
  assert.equal(imported.status, 200, await imported.clone().text());
  assert.deepEqual(await imported.json(), { added: 1, skipped: 0 });
  const hostApplication = {
    name: "Test Host", email: "creator@example.com", phone: "Contact by Kakao",
    language_targets: "English", platform: "Instagram", channel_url: "@testhost",
    experience: "6-10", availability: "Weekday evenings", privacy_consent: true,
  };
  assert.equal((await request("/api/live/apply", "POST", hostApplication)).status, 401);
  assert.equal((await request("/api/live/apply", "POST", hostApplication, brandCookie)).status, 403);
  assert.equal((await request("/api/live/apply", "POST", hostApplication, creatorCookie)).status, 403);
  const guestPage = await request("/live/apply");
  assert.match(await guestPage.text(), /가입·로그인 후 신청하세요/);
  const basicPage = await request("/live/apply", "GET", undefined, creatorCookie);
  const basicHtml = await basicPage.text();
  assert.match(basicHtml, /현재 계정은 브론즈 인증 전입니다/);
  assert.match(basicHtml, /href="\/profile">브론즈 인증하기/);
  db.prepare("UPDATE influencer_profiles SET onboarding_approved=1 WHERE user_id=(SELECT id FROM users WHERE email='creator@example.com')").run();
  assert.equal((await request("/api/live/apply", "POST", { ...hostApplication, email: "other@example.com" }, creatorCookie)).status, 409);
  const eligiblePage = await request("/live/apply", "GET", undefined, creatorCookie);
  const eligibleHtml = await eligiblePage.text();
  assert.match(eligibleHtml, /value="creator@example.com"/);
  assert.match(eligibleHtml, /href="#host-application">조건 확인 후 지원서 작성/);
  const publicApply = await request("/api/live/apply", "POST", hostApplication, creatorCookie);
  assert.equal(publicApply.status, 200, await publicApply.clone().text());
  const duplicate = await request("/api/work/admin/live/applicants/import", "POST", {
    rows: [{ name: "Amara Chen", email: "AMARA@example.com", phone: "01012345678" }],
  }, adminCookie);
  assert.deepEqual(await duplicate.json(), { added: 0, skipped: 1 });
  assert.equal((db.prepare("SELECT COUNT(*) AS n FROM live_host_email_outbox").get() as any).n, 0);
  const preview = await request("/api/work/admin/live/applicants/1/email-preview", "GET", undefined, adminCookie);
  assert.equal(preview.status, 200);
  const copy = (await preview.json()) as any;
  assert.match(copy.subject, /최종 선정 안내/);
  assert.match(copy.body, /20개 제품/);
  assert.match(copy.body, /고정급여나 기본급은 지급되지 않습니다/);
  assert.match(copy.body, /There is no fixed salary or base pay/);
  assert.match(copy.body, /three live sessions per week/);
  assert.match(copy.body, /hosannagod@gmail.com/);
  assert.doesNotMatch(copy.body, /30개 품목/);
  assert.match(copy.body, /선별자 정보 입력하기 \/ Complete host details/);
  assert.match(copy.body, /Complete host details \/ 선별자 정보 입력하기/);
  assert.match(copy.body, /선정 안내 후 3일 이내/);
  assert.match(copy.body, /within 3 days of this selection notice/);
  const env = {
    EMAIL_PROVIDER: "brevo", EMAIL_FROM: "notifications@seoulscent.kr",
    APP_ORIGIN: "https://seoul-scent.onrender.com", BREVO_API_KEY: "test-key", EMAIL_DAILY_LIMIT: "100",
  };
  const before = { ...process.env };
  Object.assign(process.env, env);
  try {
    const selectedAt = Date.now();
    const selected = await request("/api/work/admin/live/applicants/1/select", "POST", {}, adminCookie);
    assert.equal(selected.status, 200, await selected.clone().text());
    assert.equal((db.prepare("SELECT COUNT(*) AS n FROM live_host_email_outbox").get() as any).n, 1);
    const expiresAt = (db.prepare("SELECT token_expires_at FROM live_host_applicants WHERE id=1").get() as any).token_expires_at;
    assert.ok(expiresAt >= selectedAt + 3 * 86400_000);
    assert.ok(expiresAt <= Date.now() + 3 * 86400_000);
    assert.equal((await request("/api/work/admin/live/applicants/1/select", "POST", {}, brandCookie)).status, 403);
    const row = db.prepare("SELECT primary_url FROM live_host_email_outbox WHERE applicant_id=1").get() as any;
    const selectedList = await request("/api/work/admin/live/applicants", "GET", undefined, adminCookie);
    assert.equal(((await selectedList.json()) as any).applicants.find((a: any) => a.id === 1).info_link, row.primary_url);
    const token = row.primary_url.split("/").pop();
    const link = `/api/live/complete/${token}`;
    assert.equal((await request(link)).status, 200);
    const sends: string[] = [];
    await emailWorker(db, env, async (_url, init) => {
      sends.push(String(init?.body));
      return new Response(JSON.stringify({ messageId: "test-message" }), { status: 201, headers: { "Content-Type": "application/json" } });
    })();
    assert.equal(sends.length, 1);
    assert.match(sends[0], /Complete host details/);
    const sent = JSON.parse(sends[0]);
    assert.equal((sent.htmlContent.match(/<a href="https:\/\/seoul-scent\.onrender\.com\/live\/complete\//g) || []).length, 2);
    assert.equal((sent.textContent.match(/https:\/\/seoul-scent\.onrender\.com\/live\/complete\//g) || []).length, 2);
    assert.equal((db.prepare("SELECT status FROM live_host_email_outbox WHERE applicant_id=1").get() as any).status, "sent");
    const scheduledAt = Date.now() + 3600_000;
    const deadlineAt = scheduledAt + 4 * 86400_000;
    const reminder = {
      applicant_ids: [1], expected_emails: ["amara@example.com"], scheduled_at: scheduledAt, deadline_at: deadlineAt,
      subject: "[Seoul Scent] Final host reminder", body: "[국문 안내]\n{{NAME}}님, 오늘까지 입력해 주세요.\n{{LINK}}\n[English Notice]\nPlease complete today.\n{{LINK}}",
    };
    assert.equal((await request("/api/work/admin/live/reminders", "POST", reminder, brandCookie)).status, 403);
    const reminderPreview = await request("/api/work/admin/live/reminders", "POST", reminder, adminCookie);
    assert.equal(reminderPreview.status, 200);
    assert.equal(((await reminderPreview.json()) as any).count, 1);
    const reminderQueued = await request("/api/work/admin/live/reminders", "POST", {...reminder,dry_run:false}, adminCookie);
    assert.equal(reminderQueued.status, 200, await reminderQueued.clone().text());
    assert.equal((db.prepare("SELECT token_expires_at FROM live_host_applicants WHERE id=1").get() as any).token_expires_at, deadlineAt);
    assert.equal((await request("/api/work/admin/live/reminders", "POST", {...reminder,dry_run:false}, adminCookie)).status, 409);
    const details = {
      legal_name: "Amara Chen", phone: "01012345678", postal_code: "12345", address: "서울특별시 테스트로 1",
      address_detail: "101호", platform_account: "TikTok @amara", fixed_schedule: "월/수/금 20:00", terms_acknowledged: true,
    };
    const complete = await request(link, "POST", details);
    assert.equal(complete.status, 200, await complete.clone().text());
    assert.equal((await request(link)).status, 410);
    assert.equal((await request(link, "POST", details)).status, 410);
    const list = await request("/api/work/admin/live/applicants", "GET", undefined, adminCookie);
    assert.equal(list.status, 200);
    const applicants = ((await list.json()) as any).applicants;
    const applicant = applicants[0];
    assert.equal(applicant.status, "new");
    const selectedApplicant = applicants.find((a: any) => a.id === 1);
    assert.equal(selectedApplicant.status, "info_submitted");
    assert.equal(selectedApplicant.shipping_address, "서울특별시 테스트로 1");
    assert.equal(selectedApplicant.token_hash, undefined);
  } finally {
    for (const key of Object.keys(env)) {
      if (before[key] === undefined) delete process.env[key];
      else process.env[key] = before[key];
    }
    db.close();
  }
});

import type { openDb } from "./db.js";
import { overdueFinalPrefix, overdueFinalRows, overdueFinalBody } from "./overdue-final-email.js";
type DB = ReturnType<typeof openDb>;
type Env = Record<string, string | undefined>;
type Fetch = typeof fetch;
const validEmail = (s: string) =>
  /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(s);

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[char]!);

function emailHtml(text: string, primary?: { url: string; label: string }, liveHost = false, heroUrl?: string) {
  const visibleText = primary
    ? text.split("\n").filter((line) => {
        const value = line.trim();
        return value !== primary.url && value !== `캠페인 관리: ${primary.url}`;
      }).join("\n").replace(/\n{3,}/g, "\n\n")
    : text;
  const urls = /https?:\/\/[^\s<>"']+/g;
  const render = (value: string) => {
    let html = "";
    let cursor = 0;
    for (const match of value.matchAll(urls)) {
      const start = match.index;
      const raw = match[0];
      const url = raw.replace(/[),.;!?]+$/g, "");
      html += escapeHtml(value.slice(cursor, start));
      html += `<a href="${escapeHtml(url)}" style="color:#28523d;text-decoration:underline">${escapeHtml(url)}</a>`;
      html += escapeHtml(raw.slice(url.length));
      cursor = start + raw.length;
    }
    return (html + escapeHtml(value.slice(cursor))).replace(/\n/g, "<br>");
  };
  const footer = primary ? visibleText.lastIndexOf("\n\nSeoul Scent") : -1;
  const message = footer < 0 ? visibleText : visibleText.slice(0, footer);
  const button = primary
    ? `<p style="margin:24px 0"><a href="${escapeHtml(primary.url)}" style="display:inline-block;background:#28523d;color:#ffffff;padding:12px 18px;border-radius:6px;text-decoration:none;font-weight:600">${escapeHtml(primary.label)}</a></p>`
    : "";
  if (liveHost && primary) {
    const englishAt = visibleText.indexOf("[English Notice]");
    if (englishAt >= 0) {
      const korean = visibleText.slice(0, englishAt).trim();
      const english = visibleText.slice(englishAt).trim();
      const action = (label: string) => `<p style="margin:20px 0 28px"><a href="${escapeHtml(primary.url)}" style="display:inline-block;background:#28523d;color:#ffffff;padding:12px 18px;border-radius:6px;text-decoration:none;font-weight:600">${escapeHtml(label)}</a></p>`;
      return `<!doctype html><html><body><div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f312b">${render(korean)}${action("선별자 정보 입력하기 / Complete host details")}<hr style="border:0;border-top:1px solid #d9e2d9;margin:28px 0">${render(english)}${action("Complete host details / 선별자 정보 입력하기")}</div></body></html>`;
    }
  }
  const hostProcessImage = /\/live-host-process-(?:10-)?en\.png$/.test(heroUrl || "");
  const heroAlt = hostProcessImage
    ? "From contract signing to your first live broadcast: six-step process"
    : "Seoul Scent K-beauty campaigns";
  const heroImage = heroUrl ? `<img src="${escapeHtml(heroUrl)}" alt="${heroAlt}" width="640" style="display:block;width:100%;max-width:640px;height:auto;border-radius:12px">` : "";
  const hero = heroUrl ? hostProcessImage
    ? `<div style="margin:0 0 24px">${heroImage}</div>`
    : `<a href="${escapeHtml(heroUrl)}" style="display:block;margin:0 0 24px">${heroImage}</a>` : "";
  const beforeContractLink = hostProcessImage ? message.indexOf("\n\nReview and sign:") : -1;
  const content = beforeContractLink >= 0
    ? `${render(message.slice(0, beforeContractLink))}${hero}${render(message.slice(beforeContractLink))}`
    : `${hero}${render(message)}`;
  return `<!doctype html><html><body><div style="font-family:Arial,sans-serif;line-height:1.6;color:#1f312b">${content}${button}${footer < 0 ? "" : render(visibleText.slice(footer))}</div></body></html>`;
}

export function emailConfig(env: Env = process.env) {
  const provider = env.EMAIL_PROVIDER || "none";
  const from = env.EMAIL_FROM || "";
  const replyTo = env.EMAIL_REPLY_TO || "";
  let origin = "";
  try {
    const url = new URL(env.APP_ORIGIN || "");
    if (url.protocol === "https:" && !url.username && !url.password)
      origin = url.origin;
  } catch {}
  const dailyLimit = Number(env.EMAIL_DAILY_LIMIT || "100");
  const configured =
    !!origin &&
    validEmail(from) &&
    (!replyTo || validEmail(replyTo)) &&
    Number.isInteger(dailyLimit) &&
    dailyLimit >= 1 &&
    dailyLimit <= 2000 &&
    provider === "brevo" &&
    !!env.BREVO_API_KEY;
  return { provider, from, replyTo, origin, dailyLimit, configured };
}

export async function sendPasswordResetEmail(
  recipient: string,
  token: string,
  env: Env = process.env,
  request: Fetch = fetch,
) {
  const config = emailConfig(env);
  if (!config.configured || !validEmail(recipient))
    throw new Error("Password reset email unavailable");
  const link = `${config.origin}/password-reset#token=${encodeURIComponent(token)}`;
  const text = `English\n\nUse this link to set a new Seoul Scent password. It expires in 30 minutes and can only be used once. If you did not request this, you can ignore this email.\n\n${link}\n\n--------------------\n\n한국어\n\n아래 링크에서 새 비밀번호를 설정해 주세요. 링크는 30분 동안 한 번만 사용할 수 있습니다. 직접 요청하지 않았다면 이 메일을 무시해 주세요.\n\n${link}\n\nSeoul Scent`;
  await checked(
    await request("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      signal: AbortSignal.timeout(20_000),
      headers: {
        "api-key": env.BREVO_API_KEY!,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: { name: "Seoul Scent", email: config.from },
        to: [{ email: recipient }],
        ...(config.replyTo ? { replyTo: { email: config.replyTo } } : {}),
        subject: "[Seoul Scent] Reset your password / 비밀번호 재설정",
        textContent: text,
        htmlContent: emailHtml(text, { url: link, label: "Reset password / 비밀번호 재설정" }),
      }),
    }),
  );
}

// Called inside the same transaction as selection. No past selections are backfilled.
export function queueSelectionEmail(
  db: DB,
  applicationId: number,
  env: Env = process.env,
  now = Date.now(),
) {
  if (emailConfig(env).provider !== "brevo") return;
  const row = db
    .prepare(
      `SELECT u.email,u.name,c.title,c.title_en,a.participation_due FROM applications a
    JOIN users u ON u.id=a.influencer_id JOIN campaigns c ON c.id=a.campaign_id
    WHERE c.deleted_at=0 AND a.id=? AND u.suspended_at=0
      AND NOT EXISTS (SELECT 1 FROM blocked_emails WHERE email=lower(u.email))`,
    )
    .get(applicationId) as any;
  if (!row) throw new Error("Selection recipient not found");
  const title = row.title_en || row.title;
  const due = row.participation_due || now + 259200000;
  const dueKo = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit", hour12: false }).format(due);
  const dueEn = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: false }).format(due);
  const subject = "[Seoul Scent] Campaign selection / 캠페인 선정 안내";
  const body = `English

Hello ${row.name},

You have been selected for the campaign: ${title}.

Please confirm your participation by ${dueEn} (KST), within 3 days of selection. After the deadline, you cannot confirm participation or edit the shipping address for this campaign, and the product cannot be shipped.

Please sign in and open My Campaigns → Selected Campaigns.
- Check or update your shipping address for this campaign.
- Complete any required consent.
- Check the boxes confirming your participation, that you have read the content guide, and that you will upload by the deadline.

Save your confirmation after checking all items.

Even if you have already entered an address, you must confirm it for this campaign before your product can be shipped.

--------------------

한국어

안녕하세요, ${row.name}님.

${row.title} 캠페인에 선정되었습니다.

참여 확인 기한: ${dueKo} (한국시간, 선정 후 3일). 기한이 지나면 이 캠페인의 참여 확인과 배송지 수정이 마감되며 제품을 발송할 수 없습니다.

로그인 후 내 캠페인 → 선정된 캠페인에서 아래 항목을 확인하고 저장해 주세요.
- 이번 캠페인의 배송지를 확인하거나 수정해 주세요.
- 필수 동의를 완료해 주세요.
- 참여 의사·콘텐츠 가이드 확인·기한 내 업로드 약속 항목을 모두 체크해 주세요.

기존에 배송지를 등록하셨더라도 이번 캠페인에서 다시 확인해야 제품 발송이 가능합니다.

`;
  db.prepare(
    `INSERT OR IGNORE INTO email_outbox(application_id,event_key,recipient,subject,body,next_attempt,created_at)
    VALUES(?,?,?,?,?,?,?)`,
  ).run(
    applicationId,
    `selection:${applicationId}`,
    row.email,
    subject,
    body,
    now,
    now,
  );
}

// One selection notice per campaign when recruitment closes.
export function queueBrandCampaignClosedEmail(
  db: DB,
  campaignId: number,
  env: Env = process.env,
  now = Date.now(),
) {
  if (emailConfig(env).provider !== "brevo") return false;
  const row = db.prepare(`SELECT c.title,c.status,c.is_draft,c.deleted_at,
    b.name AS brand_name,b.email AS brand_email,b.username AS brand_username,
    (SELECT MIN(id) FROM applications WHERE campaign_id=c.id) AS application_id,
    (SELECT COUNT(*) FROM applications WHERE campaign_id=c.id AND status='applied') AS applicant_count
    FROM campaigns c JOIN users b ON b.id=c.brand_id WHERE c.id=?`).get(campaignId) as any;
  if (!row || row.status !== "closed" || row.is_draft || row.deleted_at || !row.application_id ||
      !validEmail(row.brand_email) || row.brand_email === row.brand_username) return false;
  const subject = `[Seoul Scent] 모집 마감·선정 안내 / Selection needed · ${row.title}`;
  const body = `English

Hello ${row.brand_name},

Recruitment for ${row.title} has closed. ${row.applicant_count} applicant(s) are awaiting selection. Please review the applicants and select your creators. Each selected creator has 3 days to confirm participation and their shipping address. Please wait for the separate shipping summary before dispatching products.

--------------------

한국어

안녕하세요, ${row.brand_name} 담당자님.

${row.title} 캠페인 모집이 마감되었습니다. 현재 미선정 지원자는 ${row.applicant_count}명입니다. 지원자를 검토하고 선정해 주세요. 선정된 인플루언서는 3일 동안 참여 의사와 배송지를 확인합니다. 제품은 별도로 보내드릴 배송 안내 메일을 확인한 뒤 발송해 주세요.

캠페인 관리: `;
  return db.prepare(`INSERT OR IGNORE INTO email_outbox(application_id,event_key,recipient,subject,body,next_attempt,created_at)
    VALUES(?,?,?,?,?,?,?)`).run(row.application_id, `brand_campaign_closed:${campaignId}`,
    row.brand_email, subject, body, now, now).changes > 0;
}

// An operator-requested follow-up, at most once per campaign, after the first notice was sent.
export function queueBrandSelectionReminderEmail(
  db: DB,
  campaignId: number,
  env: Env = process.env,
  now = Date.now(),
) {
  if (!emailConfig(env).configured) return false;
  const row = db.prepare(`SELECT c.title,c.status,c.is_draft,c.deleted_at,
    b.name AS brand_name,b.email AS brand_email,b.username AS brand_username,
    (SELECT MIN(id) FROM applications WHERE campaign_id=c.id) AS application_id,
    (SELECT COUNT(*) FROM applications WHERE campaign_id=c.id AND status='applied') AS applicant_count,
    (SELECT status FROM email_outbox WHERE event_key='brand_campaign_closed:' || c.id) AS closed_mail_status
    FROM campaigns c JOIN users b ON b.id=c.brand_id WHERE c.id=?`).get(campaignId) as any;
  if (!row || row.status !== "closed" || row.is_draft || row.deleted_at || !row.application_id ||
      row.applicant_count < 1 || row.closed_mail_status !== "sent" ||
      !validEmail(row.brand_email) || row.brand_email === row.brand_username) return false;
  const subject = `[Seoul Scent] 선정 요청 리마인드 / Creator selection reminder · ${row.title}`;
  const body = `English

Hello ${row.brand_name},

This is a reminder to review the ${row.applicant_count} applicant(s) still awaiting selection for ${row.title}. Please select the creators on the campaign page. Selected creators then have 3 days to confirm participation and their shipping address. Please wait for our separate shipping summary before dispatching products.

--------------------

한국어

안녕하세요, ${row.brand_name} 담당자님.

${row.title} 캠페인에서 현재 ${row.applicant_count}명의 지원자가 선정을 기다리고 있습니다. 캠페인 페이지에서 지원자를 검토하고 선정해 주세요. 선정된 인플루언서는 3일 동안 참여 의사와 배송지를 확인합니다. 제품은 별도 배송 안내 메일을 확인한 뒤 발송해 주세요.

캠페인 관리: `;
  return db.prepare(`INSERT OR IGNORE INTO email_outbox(application_id,event_key,recipient,subject,body,next_attempt,created_at)
    VALUES(?,?,?,?,?,?,?)`).run(row.application_id, `brand_campaign_reminder:${campaignId}`,
    row.brand_email, subject, body, now, now).changes > 0;
}

// One shipping summary per campaign after the confirmation windows have ended.
export function queueBrandCampaignShippingEmail(
  db: DB,
  campaignId: number,
  env: Env = process.env,
  now = Date.now(),
) {
  if (emailConfig(env).provider !== "brevo") return false;
  const closedNotice = db.prepare("SELECT created_at FROM email_outbox WHERE event_key=?")
    .get(`brand_campaign_closed:${campaignId}`) as { created_at: number } | undefined;
  if (!closedNotice || now < closedNotice.created_at + 259200000) return false;
  const row = db.prepare(`SELECT c.title,c.status,c.deleted_at,b.name AS brand_name,
    b.email AS brand_email,b.username AS brand_username,
    (SELECT MIN(id) FROM applications WHERE campaign_id=c.id) AS application_id,
    COUNT(a.id) AS selected_count,
    COALESCE(SUM(CASE WHEN a.participation_confirmed_at>0 AND a.address<>'' AND a.tracking_number='' THEN 1 ELSE 0 END),0) AS ready_count,
    COALESCE(SUM(CASE WHEN a.tracking_number<>'' THEN 1 ELSE 0 END),0) AS shipped_count,
    COALESCE(MAX(a.participation_due),0) AS latest_due
    FROM campaigns c JOIN users b ON b.id=c.brand_id
    LEFT JOIN applications a ON a.campaign_id=c.id AND a.status NOT IN ('applied','rejected','no_show')
    WHERE c.id=? GROUP BY c.id`).get(campaignId) as any;
  if (!row || row.status !== "closed" || row.deleted_at || !row.application_id ||
      !row.selected_count || now < row.latest_due || !validEmail(row.brand_email) ||
      row.brand_email === row.brand_username) return false;
  const subject = `[Seoul Scent] 배송 대상 확인 / Shipping summary · ${row.title}`;
  const body = `English

Hello ${row.brand_name},

The participation confirmation period for ${row.title} has ended. ${row.ready_count} creator(s) have confirmed and are ready for shipment; ${row.shipped_count} have tracking numbers already. Please check the campaign page and ship only to confirmed creators with an address. Enter the carrier and tracking number after dispatch. Do not ship to creators who have not confirmed.

--------------------

한국어

안녕하세요, ${row.brand_name} 담당자님.

${row.title} 캠페인의 참여 확인 기간이 끝났습니다. 현재 배송 가능한 확인 완료자는 ${row.ready_count}명이며, ${row.shipped_count}명은 송장번호가 등록되어 있습니다. 캠페인 관리에서 참여 확인과 배송지를 확인하고 확정된 분에게만 발송해 주세요. 발송 후 택배사와 송장번호를 등록해 주세요. 확인하지 않은 분에게는 발송하지 마세요.

캠페인 관리: `;
  return db.prepare(`INSERT OR IGNORE INTO email_outbox(application_id,event_key,recipient,subject,body,next_attempt,created_at)
    VALUES(?,?,?,?,?,?,?)`).run(row.application_id, `brand_campaign_shipping:${campaignId}`,
    row.brand_email, subject, body, now, now).changes > 0;
}

class DeliveryError extends Error {
  constructor(
    public code: string,
    public permanent = false,
  ) {
    super(code);
  }
}
async function checked(response: Response) {
  if (!response.ok)
    throw new DeliveryError(
      `provider_http_${response.status}`,
      response.status >= 400 &&
        response.status < 500 &&
        ![401, 403, 408, 429].includes(response.status),
    );
  return response;
}
export async function deliverEmail(row: any, env: Env, request: Fetch = fetch) {
  const config = emailConfig(env);
  if (!config.configured) throw new DeliveryError("configuration_missing");
  if (!validEmail(row.recipient))
    throw new DeliveryError("invalid_recipient", true);
  const campaignMail = /^(?:brand_campaign_(?:closed|shipping|reminder)|brand_custom):(\d+)(?::[a-z0-9-]+)?$/.exec(String(row.event_key));
  const actionUrl = row.broadcast ? null :
    new URL(campaignMail ? `/campaigns/${campaignMail[1]}` : `/applications/${row.application_id}`, config.origin).href;
  const text = row.broadcast ? row.body :
    row.body +
    actionUrl +
    (campaignMail
      ? "\n\nSeoul Scent\nThis email relates to a campaign you manage. / 운영 중인 캠페인의 진행 안내입니다."
      : "\n\nSeoul Scent\nThis email relates to a campaign you applied for. / 지원한 캠페인의 진행 안내입니다.");
  const campaignsUrl = new URL("/campaigns", config.origin).href;
  const campaignBroadcast = row.broadcast && row.body.split(/\r?\n/).some((line: string) => line.trim() === campaignsUrl);
  const primary = row.primary_url ? {
    url: row.primary_url,
    label: "Complete host details / 선별자 정보 입력하기",
  } : actionUrl ? {
    url: actionUrl,
    label: campaignMail ? "Review campaign / 캠페인 확인하기" : "Open My Campaigns / 내 캠페인 열기",
  } : campaignBroadcast ? {
    url: campaignsUrl,
    label: /[\u3131-\u318e\uac00-\ud7a3]/.test(row.body) ? "Explore campaigns / 캠페인 보기" : "Explore campaigns",
  } : undefined;
  const signal = AbortSignal.timeout(20_000);
  const response = await checked(
    await request("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      signal,
      headers: {
        "api-key": env.BREVO_API_KEY!,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: { name: "Seoul Scent", email: config.from },
        to: [{ email: row.recipient }],
        ...(config.replyTo ? { replyTo: { email: config.replyTo } } : {}),
        subject: row.subject,
        textContent: text,
        htmlContent: (row.broadcast && row.html_body) || emailHtml(text, primary, row.live === true,
          String(row.event_key).startsWith("live-host-contract:") ? `${config.origin}/assets/${row.body.includes("Choose 10 products")?"live-host-process-10-en.png":"live-host-process-en.png"}` :
          String(row.event_key).startsWith("new-campaigns-2026-12:") ? "https://raw.githubusercontent.com/hosannagod/ygsc-beauty/97be428f2c8cb43a0d69cbe91200e71519740dd3/seoul-scent/public/assets/seoul-scent-new-campaigns-dec-2026.jpg" : undefined),
      }),
    }),
  );
  return String(((await response.json()) as any).messageId || "accepted").slice(
    0,
    500,
  );
}

export function emailStatus(db: DB, env: Env = process.env) {
  const config = emailConfig(env);
  return {
    provider: config.provider,
    configured: config.configured,
    daily_limit: config.dailyLimit,
    attempts_last_24h: (db.prepare(`SELECT
      (SELECT COUNT(*) FROM email_attempts WHERE created_at>?) +
      (SELECT COUNT(*) FROM password_reset_mail_attempts WHERE created_at>?) +
      (SELECT COUNT(*) FROM broadcast_email_attempts WHERE created_at>?) +
      (SELECT COUNT(*) FROM live_host_email_outbox WHERE last_attempt>?) AS n`)
      .get(Date.now() - 86400_000, Date.now() - 86400_000, Date.now() - 86400_000, Date.now() - 86400_000) as { n: number }).n,
    counts: db
      .prepare(
        "SELECT status,COUNT(*) AS count FROM email_outbox GROUP BY status",
      )
      .all(),
    broadcast_counts: db.prepare("SELECT status,COUNT(*) AS count FROM broadcast_email_outbox GROUP BY status").all(),
    live_host_counts: db.prepare("SELECT status,COUNT(*) AS count FROM live_host_email_outbox GROUP BY status").all(),
    november_broadcast: db.prepare("SELECT CASE WHEN next_attempt<? THEN 'today' ELSE 'tomorrow' END AS batch,status,COUNT(*) AS count FROM broadcast_email_outbox WHERE event_key LIKE 'november-2026-invitation:%' GROUP BY batch,status").all(Date.parse("2026-11-05T00:00:00+09:00")),
    campaign_update_broadcast: db.prepare("SELECT CASE WHEN event_key LIKE 'campaign-update-2026-11-09:today:%' THEN 'today' ELSE 'tomorrow' END AS batch,status,COUNT(*) AS count FROM broadcast_email_outbox WHERE event_key LIKE 'campaign-update-2026-11-09:%' GROUP BY batch,status").all(),
    messages: db
      .prepare(
        `SELECT id,application_id,event_key,recipient,status,attempts,last_error,created_at,sent_at
      FROM email_outbox ORDER BY id DESC LIMIT 50`,
      )
      .all(),
  };
}

export function emailWorker(
  db: DB,
  env: Env = process.env,
  request: Fetch = fetch,
) {
  let busy = false;
  return async (now = Date.now()) => {
    if (busy || !emailConfig(env).configured) return;
    busy = true;
    try {
      const claim = db.transaction(() => {
        db.prepare(
          "UPDATE email_outbox SET status='pending' WHERE status='sending' AND last_attempt<?",
        ).run(now - 15 * 60_000);
        db.prepare(
          "UPDATE email_outbox SET status='failed',last_error='campaign_deleted' WHERE status='pending' AND application_id IN (SELECT a.id FROM applications a JOIN campaigns c ON c.id=a.campaign_id WHERE c.deleted_at>0)",
        ).run();
        db.prepare(`UPDATE email_outbox SET status='failed',last_error='recipient_suppressed'
          WHERE status IN ('pending','sending') AND lower(recipient) IN (SELECT email FROM blocked_emails)`).run();
        db.prepare("UPDATE broadcast_email_outbox SET status='pending' WHERE status='sending' AND last_attempt<?").run(now - 15 * 60_000);
        db.prepare(`UPDATE broadcast_email_outbox SET status='failed',last_error='recipient_suppressed'
          WHERE status IN ('pending','sending') AND (lower(recipient) IN (SELECT email FROM blocked_emails)
            OR user_id IN (SELECT id FROM users WHERE suspended_at>0))`).run();
        const recent = db
          .prepare(
          "SELECT (SELECT COUNT(*) FROM email_attempts WHERE created_at>?) + (SELECT COUNT(*) FROM password_reset_mail_attempts WHERE created_at>?) + (SELECT COUNT(*) FROM broadcast_email_attempts WHERE created_at>?) + (SELECT COUNT(*) FROM live_host_email_outbox WHERE last_attempt>?) AS n",
          )
          .get(now - 86400_000, now - 86400_000, now - 86400_000, now - 86400_000) as any;
        if (recent.n >= emailConfig(env).dailyLimit) return null;
        const row = db
          .prepare(
            "SELECT * FROM email_outbox WHERE status='pending' AND next_attempt<=? AND event_key NOT LIKE 'brand_shipping_ready:%' AND lower(recipient) NOT IN (SELECT email FROM blocked_emails) AND application_id IN (SELECT a.id FROM applications a JOIN campaigns c ON c.id=a.campaign_id WHERE c.deleted_at=0) ORDER BY id LIMIT 1",
          )
          .get(now) as any;
        if (row) {
          db.prepare("UPDATE email_outbox SET status='sending',attempts=attempts+1,last_attempt=? WHERE id=?").run(now, row.id);
          db.prepare("INSERT INTO email_attempts(email_id,created_at) VALUES(?,?)").run(row.id, now);
          return { ...row, attempts: row.attempts + 1, broadcast: false };
        }
        const broadcast = db.prepare(`SELECT b.*,u.email AS current_email FROM broadcast_email_outbox b JOIN users u ON u.id=b.user_id
          WHERE b.status='pending' AND b.next_attempt<=? AND u.role='influencer' AND u.suspended_at=0
          AND lower(u.email) NOT IN (SELECT email FROM blocked_emails)
          ORDER BY b.next_attempt,b.id LIMIT 1`).get(now) as any;
        if (!broadcast) {
          db.prepare("UPDATE live_host_email_outbox SET status='pending' WHERE status='sending' AND last_attempt<?").run(now - 15 * 60_000);
          db.prepare(`UPDATE live_host_email_outbox SET status='failed',last_error='recipient_suppressed'
            WHERE status IN ('pending','sending') AND lower(recipient) IN (SELECT email FROM blocked_emails)`).run();
          db.prepare(`UPDATE live_host_email_outbox SET status='failed',last_error='expired_link'
            WHERE status='pending' AND applicant_id IN
              (SELECT id FROM live_host_applicants WHERE token_expires_at<=?)`).run(now);
          const live = db.prepare(`SELECT e.* FROM live_host_email_outbox e JOIN live_host_applicants a ON a.id=e.applicant_id
            WHERE e.status='pending' AND e.next_attempt<=? AND a.status='info_requested' AND a.token_expires_at>?
            AND lower(e.recipient) NOT IN (SELECT email FROM blocked_emails)
            ORDER BY e.next_attempt,e.id LIMIT 1`).get(now,now) as any;
          if (!live) return null;
          db.prepare("UPDATE live_host_email_outbox SET status='sending',attempts=attempts+1,last_attempt=? WHERE id=?").run(now, live.id);
          return { ...live, attempts: live.attempts + 1, broadcast: true, live: true };
        }
        db.prepare("UPDATE broadcast_email_outbox SET status='sending',recipient=?,attempts=attempts+1,last_attempt=? WHERE id=?")
          .run(broadcast.current_email, now, broadcast.id);
        db.prepare("INSERT INTO broadcast_email_attempts(email_id,created_at) VALUES(?,?)").run(broadcast.id, now);
        return { ...broadcast, recipient: broadcast.current_email, attempts: broadcast.attempts + 1, broadcast: true };
      });
      const row = claim();
      if (!row) return;
      const outbox = row.live ? "live_host_email_outbox" : row.broadcast ? "broadcast_email_outbox" : "email_outbox";
      const suppressed = row.broadcast && !row.live
        ? db.prepare("SELECT 1 FROM users WHERE id=? AND suspended_at>0").get(row.user_id)
        : false;
      if (suppressed || db.prepare("SELECT 1 FROM blocked_emails WHERE email=lower(?)").get(row.recipient)) {
        db.prepare(`UPDATE ${outbox} SET status='failed',last_error='recipient_suppressed' WHERE id=?`)
          .run(row.id);
        return;
      }
      if (row.broadcast && String(row.event_key).startsWith(overdueFinalPrefix)) {
        const remaining = overdueFinalRows(db, row.user_id);
        if (!remaining.length) {
          db.prepare("UPDATE broadcast_email_outbox SET status='failed',last_error='no_longer_overdue' WHERE id=?").run(row.id);
          return;
        }
        row.body = overdueFinalBody(remaining);
        db.prepare("UPDATE broadcast_email_outbox SET body=? WHERE id=?").run(row.body, row.id);
      }
      try {
        const providerId = await deliverEmail(row, env, request);
        db.prepare(
          `UPDATE ${outbox} SET status='sent',provider_id=?,sent_at=?,last_error='' WHERE id=?`,
        ).run(providerId, now, row.id);
      } catch (error) {
        const code =
          error instanceof DeliveryError ? error.code : "network_or_timeout";
        const failed =
          row.attempts >= 5 ||
          (error instanceof DeliveryError && error.permanent);
        db.prepare(
          `UPDATE ${outbox} SET status=?,last_error=?,next_attempt=? WHERE id=?`,
        ).run(
          failed ? "failed" : "pending",
          code,
          now + Math.min(3600_000, 60_000 * 2 ** row.attempts),
          row.id,
        );
      }
    } finally {
      busy = false;
    }
  };
}

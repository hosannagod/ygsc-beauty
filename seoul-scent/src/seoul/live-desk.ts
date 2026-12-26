import type { Hono } from "hono";
import { createHash, randomBytes } from "node:crypto";
import type { openDb, User } from "./db.js";
import { emailConfig } from "./email.js";

type DB = ReturnType<typeof openDb>;
type App = Hono<{ Variables: { user: User | null } }>;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const plain = (value: unknown, max = 200) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!,);
const emailValid = (value: string) => /^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(value);
const jsonBody = async (c: any) => {
  const body = await c.req.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body : null;
};
const admin = (c: any) => c.get("user")?.role === "admin";
const error = (c: any, message: string, status = 400) => c.json({ error: message }, status);

function shell(title: string, mode: string, content: string) {
  return `<!doctype html><html lang="ko"><head><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=1"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${escape(title)} · Seoul Scent</title><link rel="stylesheet" href="/assets/live-desk.css"><link rel="stylesheet" href="/assets/live-catalog.css"><script src="/assets/live-desk.js" defer></script></head><body data-live-mode="${mode}">${content}</body></html>`;
}
function publicHeader() {
  return `<header class="live-header"><a class="live-logo" href="/">SEOUL SCENT<small>CREATOR COMMERCE</small></a><span class="live-bilingual">KR · EN</span></header>`;
}
function hostOverview(gate: "guest" | "verify" | "eligible" | "role" | "restricted") {
  const action = gate === "eligible"
    ? { href: "#host-application", label: "조건 확인 후 지원서 작성 / Continue to application ↓" }
    : gate === "verify"
      ? { href: "/profile", label: "브론즈 인증하기 / Get Bronze verified →" }
      : gate === "guest"
        ? { href: "/login?live=1", label: "로그인 후 신청하기 / Sign in to apply →" }
        : { href: "#host-application", label: "신청 자격 확인하기 / Check eligibility ↓" };
  const notice = gate === "verify" ? "현재 계정은 브론즈 인증 전입니다. 브론즈 이상부터 라이브커머스 호스트에 신청할 수 있습니다. / Bronze verification is required to apply."
    : gate === "guest" ? "브론즈 이상 인증을 받은 인플루언서 회원부터 신청할 수 있습니다. 먼저 로그인해 주세요. / Sign in with a verified Bronze-tier or higher creator account to apply."
    : gate === "role" ? "브론즈 이상 인플루언서 회원부터 신청할 수 있습니다. / A verified Bronze-tier or higher creator account is required."
    : gate === "restricted" ? "현재 계정은 신청이 제한되어 있습니다. 계정 상태를 확인해 주세요. / Applications are currently restricted for this account."
    : "";
  return `<section class="live-overview" aria-labelledby="live-overview-title">
    <div class="live-eyebrow">BEFORE YOU APPLY · 지원 전 확인</div>
    <h2 id="live-overview-title">어떤 활동을 하게 되나요?<small>What does hosting involve?</small></h2>
    <p class="live-overview-intro">서울센트와 함께 K-뷰티·패션·푸드 제품을 라이브로 소개하고 판매하는 호스트를 모집합니다.<br>Host live sessions featuring K-beauty, fashion and food products with Seoul Scent.</p>
    ${notice ? `<p class="live-overview-gate" role="status">${notice}</p>` : ""}
    <div class="live-overview-list">
      <div><strong>방송 일정 <small>Schedule</small></strong><p>주 3회 이상, 회당 최소 3시간씩 합의한 고정 시간대에 방송합니다.<br><span>At least 3 sessions a week, 3 hours per session, at agreed fixed times.</span></p></div>
      <div><strong>제품 지원 <small>Products</small></strong><p>초기 샘플은 10개 제품을 지원합니다. 판매 성과와 1개월 이상 안정적인 방송 운영을 확인한 뒤 품목 확대를 협의합니다.<br><span>Start with 10 sample products. We can discuss expanding the lineup after sales results and at least a month of consistent broadcasts.</span></p></div>
      <div><strong>방송 장소 <small>Setup</small></strong><p>처음에는 자택에서 방송합니다. 판매량이 늘어나면 서울 마곡 스튜디오와 전담 인력 지원을 검토합니다.<br><span>Start from home. As sales grow, studio and production support in Magok, Seoul may be discussed.</span></p></div>
      <div><strong>수익 구조 <small>Compensation</small></strong><p>고정급여 없이 판매 성과에 따른 수익 쉐어입니다. 판매가 기준 15%부터 시작하며 성과와 상호 합의에 따라 최대 30%까지 협의합니다.<br><span>No fixed salary. Sales share starts at 15% of the selling price and may be negotiated up to 30% based on performance and mutual agreement.</span></p></div>
      <div><strong>계약·진행 <small>Next steps</small></strong><p>지원서 검토 후 선정자에게 계약·배송 정보 입력 링크를 이메일로 보냅니다. 초기 계약 기간은 3개월이며, 최종 조건은 계약서에서 확정합니다.<br><span>Selected applicants receive a private link for contract and shipping details. The initial term is 3 months; final terms are set in the contract.</span></p></div>
    </div>
    <a class="live-primary live-overview-action" href="${action.href}">${action.label}</a>
  </section>`;
}
function applyPage(gate: "guest" | "verify" | "eligible" | "role" | "restricted", user?: User) {
  const form = `<form id="live-apply-form" class="live-application-form"><h2 id="host-application">지원서 작성 / Application</h2><div class="live-grid"><label>이름 / Name<input name="name" maxlength="80" required autocomplete="name" value="${escape(user?.name)}"></label><label>이메일 / Email<input name="email" type="email" maxlength="254" required autocomplete="email" readonly value="${escape(user?.email)}"></label><label>연락처 / Phone<input name="phone" type="tel" maxlength="30" required autocomplete="tel"></label><label>활동 언어·타겟 국가 / Language & audience<input name="language_targets" maxlength="180" required placeholder="English · Indonesia"></label><label>주 활동 플랫폼 / Main platform<select name="platform" required><option value="">선택 / Select</option><option>TikTok</option><option>Instagram</option><option>YouTube</option><option>Other</option></select></label><label>채널 링크 또는 계정 / Channel URL or handle<input name="channel_url" type="text" maxlength="500" required placeholder="https://... 또는 @username"></label><label>라이브 방송 경험 / Live experience<select name="experience" required><option value="">선택 / Select</option><option value="none">없음 / None</option><option value="1-5">1–5회</option><option value="6-10">6–10회</option><option value="10+">10회 이상</option></select></label><label>가능한 요일·시간 (KST) / Availability<input name="availability" maxlength="180" required placeholder="월/수/금 20:00–23:00"></label></div><label class="live-check"><input name="privacy_consent" type="checkbox" required><span>지원 검토와 연락을 위한 개인정보 수집·이용에 동의합니다. / I agree to the use of my information to review this application and contact me.</span></label><p class="live-help">이 단계에서는 샘플 배송 주소와 계약서용 본명을 받지 않습니다. / Shipping address and legal contract name are requested after selection.</p><p class="live-error" id="live-form-error" hidden></p><button class="live-primary" type="submit">지원서 제출하기 / Submit application →</button></form><div class="live-success" id="live-form-success" hidden><h2>신청이 완료되었습니다.</h2><p>검토 후 선별된 분께 다음 단계를 이메일로 안내드립니다.<br>Selected applicants will receive next steps by email.</p></div>`;
  const gateContent = gate === "eligible" ? form : `<section id="host-application" class="live-gate"><h2>${gate === "guest" ? "가입·로그인 후 신청하세요 / Sign in to apply" : gate === "verify" ? "브론즈 인증 후 신청하세요 / Bronze verification required" : gate === "restricted" ? "현재 신규 신청이 제한되어 있습니다 / Applications unavailable" : "인플루언서 계정으로 신청하세요 / Creator account required"}</h2><p>${gate === "guest" ? "서울센트 계정으로 로그인하고 브론즈 이상 인증을 받으면 라이브커머스 호스트에 지원할 수 있습니다. / Sign in or create an account, then complete Bronze verification to apply." : gate === "verify" ? "프로필에서 서울센트 홍보 인증을 제출해 승인받으세요. 인증 완료 후 이 페이지에서 지원할 수 있습니다. / Submit your Seoul Scent promotion for review in your profile. Return here once approved." : gate === "restricted" ? "계정의 신규 신청 제한 상태를 확인해 주세요. / Please check your account status." : "라이브커머스 호스트 신청은 브론즈 이상 인증을 받은 인플루언서 회원에게 열립니다. / This application is for verified Bronze-tier or higher creator accounts."}</p>${gate === "guest" ? `<div class="live-gate-actions"><a class="live-primary" href="/login?live=1">로그인 / Sign in →</a><a class="live-secondary" href="/register?live=1">회원가입 / Create account →</a></div>` : gate === "verify" ? `<a class="live-primary" href="/profile">브론즈 인증하기 / Get verified →</a>` : gate === "restricted" ? `<a class="live-primary" href="/profile">계정 상태 확인 / Check account →</a>` : `<a class="live-primary" href="/login?live=1">인플루언서 계정 로그인 / Creator sign in →</a>`}</section>`;
  return shell("라이브커머스 호스트 지원", "apply", `${publicHeader()}<main class="live-form-page"><div class="live-eyebrow">LIVE COMMERCE · HOST APPLICATION</div><h1>당신의 채널에서<br>시작되는 K-커머스</h1><p class="live-lead">서울센트와 함께 K-뷰티·패션·푸드 제품을 소개할 라이브커머스 호스트를 모집합니다.<br>Apply to host K-lifestyle live commerce with Seoul Scent.</p>${hostOverview(gate)}<div class="live-steps"><i class="on"></i><i></i></div><div class="live-note"><strong>STEP 01 · 간편 지원</strong><p>선별된 분께 계약·배송 정보 입력 링크를 별도로 보내드립니다.<br>Selected applicants receive a separate link for contract and shipping details.</p></div>${gateContent}</main>`);
}
function completePage() {
  return shell("선별자 정보 입력", "complete", `${publicHeader()}<main class="live-form-page"><div class="live-eyebrow">LIVE COMMERCE · NEXT STEP</div><div class="live-selected"><small>SELECTED APPLICANT · PRIVATE LINK</small><h1>다음 단계를 안내합니다.</h1><p>계약 검토와 샘플 배송 준비를 위한 정보를 입력해 주세요.<br>Please provide your contract and sample shipping details.</p></div><div class="live-steps"><i class="on"></i><i class="on"></i></div><p class="live-help" id="live-complete-recipient"></p><p class="live-error" id="live-complete-error" hidden></p><form id="live-complete-form" hidden><h2>계약·배송 정보 / Contract & shipping</h2><div class="live-grid"><label>계약서용 본명 / Legal full name<input name="legal_name" maxlength="80" required autocomplete="name" placeholder="외국인등록증·여권 표기대로"></label><label>한국 휴대전화 / Korean mobile<input name="phone" type="tel" maxlength="30" required autocomplete="tel"></label><label>우편번호 / Postal code<input name="postal_code" inputmode="numeric" pattern="[0-9]{5}" maxlength="5" required readonly></label><div><button class="live-address-button" id="live-address-search" type="button">⌕ 국내 주소 검색 / Search Korean address</button></div><label>기본 주소 / Address<input name="address" maxlength="250" required placeholder="검색한 주소가 표시됩니다" readonly></label><label>상세 주소 / Unit & detail<input name="address_detail" maxlength="150" required placeholder="동·호수까지 정확히 입력"></label><label>방송 플랫폼 및 계정 / Live account<input name="platform_account" maxlength="250" required placeholder="TikTok · @username"></label><label>고정 가능 요일·시간 (KST) / Fixed schedule<input name="fixed_schedule" maxlength="180" required placeholder="월/수/금 20:00–23:00"></label></div><div class="live-note"><strong>주요 운영 조건 / Key terms</strong><ul><li>주 3회 이상, 회당 3시간 이상 방송 / 3+ sessions per week, 3+ hours each</li><li>초기 샘플 10개 제품 / Initial allocation: 10 products</li><li>자택 방송으로 시작, 스튜디오 지원은 별도 협의 / Home-based initially</li><li>수수료 15% 시작, 상향 조건은 계약 시 확정 / Starting at 15%, subject to contract</li><li>초기 계약 기간 3개월 / Initial three-month term</li></ul></div><label class="live-check"><input name="terms_acknowledged" type="checkbox" required><span>위 운영 조건을 확인했습니다. 최종 조건은 별도 계약서에서 확인합니다. / I have reviewed the key terms; final terms are set out in the contract.</span></label><button class="live-primary" type="submit">정보 제출하기 / Submit details →</button></form><div class="live-success" id="live-complete-success" hidden><h2>정보가 접수되었습니다.</h2><p>운영팀이 확인한 뒤 계약을 별도로 안내드립니다.<br>Our team will review your details before sending a contract.</p></div></main>`);
}
function adminPage() {
  return shell("라이브커머스 지원자", "admin", `<div class="live-admin"><aside class="live-sidebar"><a class="live-logo" href="/dashboard">SEOUL SCENT<small>ADMIN WORKSPACE</small></a><nav><a href="/dashboard">◈ &nbsp; 대시보드</a><a href="/campaigns">▤ &nbsp; 캠페인 관리</a><a href="/admin/users">♧ &nbsp; 인플루언서·등급관리</a><a class="active" href="/admin/live">◉ &nbsp; 라이브커머스</a></nav></aside><main class="live-admin-main"><div class="live-admin-top"><span>운영사 워크스페이스 / LIVE DESK</span><a href="/dashboard">대시보드로 돌아가기 ↗</a></div><div class="live-admin-heading"><div><div class="live-eyebrow">SEOUL SCENT · CREATOR COMMERCE</div><h1>라이브커머스 지원자</h1><p>신청·선별·추가 정보 입력을 한곳에서 관리합니다.</p></div><button id="live-copy-apply" type="button">공개 신청 링크 복사</button></div><nav class="live-catalog-tabs" aria-label="라이브커머스 관리 메뉴"><a class="active" href="/admin/live">호스트</a><a href="/admin/live/suppliers">공급사</a><a href="/admin/live/products">공급제품</a><a href="/admin/live/samples">샘플 배정</a><a href="/admin/live/contracts">계약 관리</a><a href="/admin/live/sample-requests">샘플 신청</a><a href="/admin/live/storefronts">판매 채널</a><a href="/admin/live/sessions">방송 기록</a><a href="/admin/live/orders">주문·정산</a></nav><div class="live-stats" id="live-stats"></div><div class="live-admin-grid"><section class="live-panel"><div class="live-panel-head"><h2>지원자 목록</h2><input id="live-search" placeholder="이름·이메일 검색" aria-label="지원자 검색"><select id="live-status-filter" aria-label="진행 상태"><option value="">전체 상태</option><option value="new">대기 인원</option><option value="hold">보류</option><option value="info_requested">정보 입력 대기 (선정자)</option><option value="info_submitted">정보 입력 완료</option><option value="rejected">미선별</option></select><select id="live-experience-filter" aria-label="방송 경험"><option value="">경험 전체</option><option value="10+">10회 이상</option><option value="6-10">6~10회</option><option value="1-5">1~5회</option><option value="none">경험 없음</option><option value="unknown">미입력</option></select><select id="live-experience-sort" aria-label="지원자 정렬"><option value="recent">최신 신청순</option><option value="most">경험 많은 순</option><option value="least">경험 적은 순</option></select></div><div class="live-table-wrap"><table><thead><tr><th>지원자</th><th>언어·타겟</th><th>방송 채널</th><th>경험</th><th>상태</th><th>신청일</th></tr></thead><tbody id="live-rows"></tbody></table></div></section><section class="live-panel live-detail" id="live-detail"><p>지원자를 선택해 주세요.</p></section></div><p class="live-admin-foot" id="live-admin-message"></p></main></div><dialog id="live-mail-dialog"><div class="live-dialog-head"><h2>선별 안내 메일</h2><button type="button" id="live-dialog-close" aria-label="닫기">×</button></div><p>선별하면 이 내용의 이메일이 발송 대기열에 등록됩니다.</p><pre id="live-mail-preview"></pre><div class="live-dialog-actions"><button type="button" id="live-select-confirm">선별 및 메일 등록</button></div></dialog>`);
}

function selectionDeadline(now: number) {
  return now + 3 * 86400_000;
}

function selectionMail(name: string, link: string, deadline = selectionDeadline(Date.now())) {
  const subject = "[SEOUL SCENT] 라이브커머스 크리에이터(호스트) 최종 선정 안내 / Live Commerce Host Selection Notice";
  const koreanParts = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", year: "numeric", month: "numeric", day: "numeric", weekday: "long", hour: "numeric", minute: "2-digit", hour12: false }).formatToParts(deadline);
  const ko = (type: string) => koreanParts.find((part) => part.type === type)?.value || "";
  const koreanDeadline = `${ko("year")}년 ${ko("month")}월 ${ko("day")}일 (${ko("weekday")}) ${ko("hour")}:${ko("minute")}`;
  const englishDeadline = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "long", hour: "numeric", minute: "2-digit", hour12: false }).format(deadline);
  const body = `[국문 안내]

${name}님, 안녕하세요. SEOUL SCENT(서울센트)입니다.
라이브커머스 크리에이터(호스트) 모집에 지원해 주셔서 감사합니다. 검토 결과, 호스트로 선정되셨음을 안내드립니다.

1. 방송 일정
주 3회 이상, 회당 최소 3시간 이상 고정 시간대 방송을 기본 조건으로 합니다. 구체적인 일정은 함께 확정합니다.

2. 제품 및 샘플
초기 샘플은 10개 제품을 지원합니다. 판매 성과와 1개월 이상 안정적인 방송 운영을 확인한 뒤, 제품 확대를 협의할 수 있습니다. 제품 카탈로그와 품목 선택 방법은 별도로 안내드립니다.

3. 방송 환경 및 수익 쉐어
초기 방송은 자택에서 진행합니다. 판매량이 늘어나면 서울 마곡 스튜디오 및 전담 인력 지원을 검토합니다.
고정급여나 기본급은 지급되지 않습니다. 호스트 보상은 제품 판매 성과에 따른 수익 쉐어 방식으로, 판매가 기준 15%부터 시작하며 성과와 상호 합의에 따라 최대 30%까지 협의합니다. 정산 대상 매출과 취소·반품·세금 처리 등 구체적인 기준은 계약서에서 확정합니다.

4. 다음 단계
선정 안내 후 3일 이내(${koreanDeadline}, 한국시간) 아래 개인별 링크에서 계약서용 본명, 연락처, 샘플 수령 주소, 방송 플랫폼과 희망 고정 시간대를 입력해 주세요. 내용을 확인한 뒤 3개월 계약서를 별도로 안내드립니다. 계약 체결과 방송·제품 일정 확정 후 방송을 시작합니다.

선별자 정보 입력하기 / Complete host details
${link}

문의: hosannagod@gmail.com / 카카오톡: bangbae3dong

[English Notice]

Hello ${name},
Thank you for applying to become a SEOUL SCENT live commerce creator (host). We are pleased to let you know that you have been selected as a host.

1. Broadcast schedule
The standard schedule is at least three live sessions per week, for at least three hours each, in agreed fixed time slots. We will confirm the exact schedule together.

2. Products and samples
The initial sample allocation is 10 products. We can discuss expanding the lineup after sales results and at least one month of consistent broadcasts. We will share the product catalog and selection process separately.

3. Broadcast setup and revenue share
Broadcasts begin from home. As sales grow, we may discuss support from a professional studio and dedicated staff in Magok, Seoul.
There is no fixed salary or base pay. Host compensation is a share of product sales: 15% of the selling price to start, with increases up to 30% subject to performance and mutual agreement. Eligible sales, cancellations, returns and tax treatment will be defined in the contract.

4. Next steps
Please use your private link within 3 days of this selection notice (by ${englishDeadline} KST) to provide your legal name, phone number, Korean sample shipping address, live platform and preferred fixed schedule. We will review the details and then send a separate three-month contract. Broadcasting begins after the contract, schedule and products are confirmed.

Complete host details / 선별자 정보 입력하기
${link}

Contact: hosannagod@gmail.com / KakaoTalk: bangbae3dong

SEOUL SCENT Team`;
  return { subject, body };
}

export function initializeLiveDesk(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS live_host_applicants (
    id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL,
    phone TEXT NOT NULL, language_targets TEXT NOT NULL DEFAULT '', platform TEXT NOT NULL DEFAULT '',
    channel_url TEXT NOT NULL DEFAULT '', experience TEXT NOT NULL DEFAULT '', availability TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '', legacy_address TEXT NOT NULL DEFAULT '', source TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','hold','rejected','info_requested','info_submitted')),
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, consent_at INTEGER NOT NULL DEFAULT 0,
    selected_at INTEGER NOT NULL DEFAULT 0, token_hash TEXT UNIQUE, token_expires_at INTEGER NOT NULL DEFAULT 0,
    legal_name TEXT NOT NULL DEFAULT '', shipping_phone TEXT NOT NULL DEFAULT '', postal_code TEXT NOT NULL DEFAULT '',
    shipping_address TEXT NOT NULL DEFAULT '', address_detail TEXT NOT NULL DEFAULT '',
    platform_account TEXT NOT NULL DEFAULT '', fixed_schedule TEXT NOT NULL DEFAULT '', terms_acknowledged_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS live_host_status ON live_host_applicants(status,created_at);
  CREATE TABLE IF NOT EXISTS live_host_email_outbox (
    id INTEGER PRIMARY KEY, applicant_id INTEGER NOT NULL REFERENCES live_host_applicants(id),
    recipient TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, primary_url TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed')),
    attempts INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER NOT NULL, last_attempt INTEGER,
    last_error TEXT NOT NULL DEFAULT '', provider_id TEXT NOT NULL DEFAULT '', sent_at INTEGER, created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS live_host_email_pending ON live_host_email_outbox(status,next_attempt);`);
}

export function registerLiveDesk(app: App, db: DB) {
  const applyState = (user: User | null) => {
    if (!user) return { gate: "guest" as const };
    if (user.role !== "influencer") return { gate: "role" as const };
    const profile = db.prepare("SELECT completed_count,onboarding_approved,blacklisted,blocked_until FROM influencer_profiles WHERE user_id=?")
      .get(user.id) as { completed_count: number; onboarding_approved: number; blacklisted: number; blocked_until: number } | undefined;
    if (user.must_change_password || user.suspended_at || profile?.blacklisted || (profile?.blocked_until || 0) > Date.now())
      return { gate: "restricted" as const };
    return { gate: profile && (profile.completed_count > 0 || profile.onboarding_approved === 1) ? "eligible" as const : "verify" as const };
  };
  app.get("/live/apply", (c) => { const user = c.get("user"); return c.html(applyPage(applyState(user).gate,user || undefined)); });
  app.get("/live/complete/:token", (c) => /^[a-f0-9]{64}$/.test(c.req.param("token")) ? c.html(completePage()) : c.notFound());
  app.get("/admin/live", (c) => admin(c) ? c.html(adminPage()) : c.get("user") ? error(c, "접근 권한이 없습니다.", 403) : c.redirect("/login"));

  app.post("/api/live/apply", async (c) => {
    const user = c.get("user");
    const state = applyState(user).gate;
    if (state === "guest") return error(c, "로그인 후 신청해 주세요.", 401);
    if (state !== "eligible") return error(c, state === "verify" ? "브론즈 이상 인증 후 신청해 주세요." : "현재 계정은 신청할 수 없습니다.", 403);
    const b = await jsonBody(c);
    if (!b) return error(c, "입력 내용을 확인해 주세요.");
    if (plain(b.email,254).toLowerCase() !== user!.email.toLowerCase()) return error(c, "로그인한 계정의 이메일로 신청해 주세요.", 409);
    const name = plain(b.name, 80), email = user!.email.toLowerCase(), phone = plain(b.phone, 30);
    const language = plain(b.language_targets, 180), platform = plain(b.platform, 30);
    const channel = plain(b.channel_url, 500), experience = plain(b.experience, 30), availability = plain(b.availability, 180);
    if (name.length < 2) return error(c, "이름을 2자 이상 입력해 주세요.");
    if (!emailValid(email)) return error(c, "이메일 주소를 확인해 주세요.");
    if (!phone) return error(c, "연락처를 입력해 주세요.");
    if (!language || !["TikTok","Instagram","YouTube","Other"].includes(platform) || !channel || !["none","1-5","6-10","10+"].includes(experience) || !availability)
      return error(c, "방송 프로필의 필수 항목을 입력해 주세요.");
    if (b.privacy_consent !== true) return error(c, "개인정보 수집·이용 동의를 확인해 주세요.");
    if (db.prepare("SELECT 1 FROM blocked_emails WHERE email=?").get(email)) return error(c, "신청을 접수할 수 없습니다.", 403);
    const now = Date.now();
    db.prepare(`INSERT OR IGNORE INTO live_host_applicants(email,name,phone,language_targets,platform,channel_url,experience,availability,source,created_at,updated_at,consent_at)
      VALUES(?,?,?,?,?,?,?,?,'web',?,?,?)`).run(email,name,phone,language,platform,channel,experience,availability,now,now,now);
    return c.json({ success: true });
  });

  app.get("/api/live/complete/:token", (c) => {
    const token = c.req.param("token");
    if (!/^[a-f0-9]{64}$/.test(token)) return error(c, "유효하지 않은 링크입니다.", 404);
    const row = db.prepare(`SELECT name,email FROM live_host_applicants
      WHERE token_hash=? AND token_expires_at>? AND status='info_requested'`).get(hash(token),Date.now());
    return row ? c.json({ applicant: row }) : error(c, "링크가 만료되었거나 이미 사용되었습니다.", 410);
  });
  app.post("/api/live/complete/:token", async (c) => {
    const token = c.req.param("token"), b = await jsonBody(c);
    if (!/^[a-f0-9]{64}$/.test(token) || !b) return error(c, "유효하지 않은 요청입니다.", 400);
    const legal = plain(b.legal_name,80), phone = plain(b.phone,30), postal = plain(b.postal_code,5), address = plain(b.address,250), detail = plain(b.address_detail,150);
    const platform = plain(b.platform_account,250), schedule = plain(b.fixed_schedule,180);
    if (legal.length<2 || !/^[+0-9 ()-]{8,30}$/.test(phone) || !/^\d{5}$/.test(postal) || !/[가-힣]{2,}/.test(address) || !detail || !platform || !schedule || b.terms_acknowledged!==true)
      return error(c,"계약·배송 정보와 운영 조건 확인을 완료해 주세요.");
    const now = Date.now();
    const result = db.prepare(`UPDATE live_host_applicants SET legal_name=?,shipping_phone=?,postal_code=?,shipping_address=?,address_detail=?,platform_account=?,fixed_schedule=?,terms_acknowledged_at=?,status='info_submitted',token_hash=NULL,token_expires_at=0,updated_at=?
      WHERE token_hash=? AND token_expires_at>? AND status='info_requested'`).run(legal,phone,postal,address,detail,platform,schedule,now,now,hash(token),now);
    return result.changes ? c.json({success:true}) : error(c,"링크가 만료되었거나 이미 사용되었습니다.",410);
  });

  app.get("/api/work/admin/live/applicants", (c) => {
    if (!admin(c)) return error(c,"접근 권한이 없습니다.",403);
    const rows = db.prepare(`SELECT a.id,a.email,a.name,a.phone,a.language_targets,a.platform,a.channel_url,
      a.experience,a.availability,a.notes,a.legacy_address,a.source,a.status,a.created_at,a.updated_at,
      a.selected_at,a.token_expires_at,a.legal_name,a.shipping_phone,a.postal_code,a.shipping_address,
      a.address_detail,a.platform_account,a.fixed_schedule,a.terms_acknowledged_at,
      u.id AS existing_user_id,e.status AS email_status,e.last_error AS email_error,
      CASE WHEN a.status='info_requested' AND a.token_expires_at>? THEN e.primary_url ELSE '' END AS info_link
      FROM live_host_applicants a LEFT JOIN users u ON lower(u.email)=a.email AND u.role='influencer' AND u.suspended_at=0
      LEFT JOIN live_host_email_outbox e ON e.id=(SELECT MAX(id) FROM live_host_email_outbox WHERE applicant_id=a.id)
      ORDER BY a.created_at DESC,a.id DESC`).all(Date.now());
    return c.json({ applicants: rows, email_configured: emailConfig().configured });
  });
  app.post("/api/work/admin/live/applicants/import", async (c) => {
    if (!admin(c)) return error(c,"접근 권한이 없습니다.",403);
    const b = await jsonBody(c);
    if (!Array.isArray(b?.rows) || b.rows.length>500) return error(c,"500건 이하의 신청 목록을 확인해 주세요.");
    const now=Date.now();
    let added=0, skipped=0;
    try {
      db.transaction(() => {
        for (const raw of b.rows) {
          const email=plain(raw?.email,254).toLowerCase(), name=plain(raw?.name,80), phone=plain(raw?.phone,30);
          if (!emailValid(email) || name.length<2 || !phone) throw new Error("신청자의 이름·이메일·연락처를 확인해 주세요.");
          if (db.prepare("SELECT 1 FROM blocked_emails WHERE email=?").get(email)) { skipped++; continue; }
          const result=db.prepare(`INSERT OR IGNORE INTO live_host_applicants(email,name,phone,language_targets,platform,channel_url,experience,availability,notes,legacy_address,source,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?,'google_forms_import',?,?)`).run(email,name,phone,plain(raw.language_targets,180),plain(raw.platform,30),plain(raw.channel_url,500),plain(raw.experience,30),plain(raw.availability,180),plain(raw.notes,2000),plain(raw.legacy_address,500),Number(raw.created_at)||now,now);
          if (result.changes) added++; else skipped++;
        }
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_host_import',?,?)")
          .run(c.get("user")!.id,JSON.stringify({added,skipped}),now);
      })();
    } catch(e) { return error(c,e instanceof Error?e.message:"가져오기에 실패했습니다."); }
    return c.json({added,skipped});
  });
  app.post("/api/work/admin/live/applicants/:id/status", async (c) => {
    if (!admin(c)) return error(c,"접근 권한이 없습니다.",403);
    const id=Number(c.req.param("id")),b=await jsonBody(c),status=plain(b?.status,30);
    if (!Number.isSafeInteger(id)||id<1||!["new","hold","rejected"].includes(status)) return error(c,"상태를 확인해 주세요.");
    const now=Date.now();
    const result=db.transaction(() => {
      const update=db.prepare("UPDATE live_host_applicants SET status=?,updated_at=? WHERE id=? AND status IN ('new','hold','rejected')").run(status,now,id);
      if (update.changes) db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_host_status',?,?)")
        .run(c.get("user")!.id,JSON.stringify({applicant_id:id,status}),now);
      return update;
    })();
    return result.changes?c.json({success:true}):error(c,"변경 가능한 지원자를 찾을 수 없습니다.",409);
  });
  app.get("/api/work/admin/live/applicants/:id/email-preview", (c) => {
    if (!admin(c)) return error(c,"접근 권한이 없습니다.",403);
    const row=db.prepare("SELECT name,email,status FROM live_host_applicants WHERE id=?")
      .get(Number(c.req.param("id"))) as any;
    if (!row) return error(c,"지원자를 찾을 수 없습니다.",404);
    const preview=selectionMail(row.name,"[선별 후 생성되는 개인별 정보 입력 링크]");
    return c.json({recipient:row.email,subject:preview.subject,body:preview.body,email_configured:emailConfig().configured});
  });
  app.post("/api/work/admin/live/applicants/:id/select", (c) => {
    if (!admin(c)) return error(c,"접근 권한이 없습니다.",403);
    const id=Number(c.req.param("id"));
    if (!Number.isSafeInteger(id)||id<1) return error(c,"지원자를 확인해 주세요.");
    const config=emailConfig();
    if (!config.configured) return error(c,"메일 발송 설정을 확인해 주세요.",503);
    const now=Date.now(), token=randomBytes(32).toString("hex");
    const row=db.prepare("SELECT id,name,email,status FROM live_host_applicants WHERE id=?").get(id) as any;
    if (!row || !["new","hold","info_requested"].includes(row.status)) return error(c,"이미 처리했거나 찾을 수 없는 지원자입니다.",409);
    if (db.prepare("SELECT 1 FROM blocked_emails WHERE email=?").get(row.email)) return error(c,"발송 제외 이메일입니다.",409);
    const link=`${config.origin}/live/complete/${token}`;
    const deadline=selectionDeadline(now);
    const message=selectionMail(row.name,link,deadline);
    db.transaction(() => {
      const changed=db.prepare("UPDATE live_host_applicants SET status='info_requested',selected_at=?,token_hash=?,token_expires_at=?,updated_at=? WHERE id=? AND status IN ('new','hold','info_requested')")
        .run(now,hash(token),deadline,now,id);
      if (!changed.changes) throw new Error("이미 처리한 지원자입니다.");
      db.prepare("UPDATE live_host_email_outbox SET status='failed',last_error='replaced_by_new_link' WHERE applicant_id=? AND status='pending'").run(id);
      db.prepare(`INSERT INTO live_host_email_outbox(applicant_id,recipient,subject,body,primary_url,next_attempt,created_at) VALUES(?,?,?,?,?,?,?)`)
        .run(id,row.email,message.subject,message.body,link,now,now);
      db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_host_selected',?,?)")
        .run(c.get("user")!.id,`applicant:${id}`,now);
    })();
    return c.json({success:true,email_status:"pending"});
  });
  app.post("/api/work/admin/live/reminders", async (c) => {
    if (!admin(c)) return error(c,"접근 권한이 없습니다.",403);
    if (!emailConfig().configured) return error(c,"메일 발송 설정을 확인해 주세요.",503);
    const b=await jsonBody(c), now=Date.now();
    const ids=Array.isArray(b?.applicant_ids) ? b.applicant_ids.map(Number) : [];
    const emails=Array.isArray(b?.expected_emails) ? b.expected_emails : [];
    const scheduled=Number(b?.scheduled_at), deadline=Number(b?.deadline_at);
    const subject=plain(b?.subject,180), template=plain(b?.body,6000);
    if (!ids.length || ids.length>100 || new Set(ids).size!==ids.length || ids.some((id:number)=>!Number.isSafeInteger(id)||id<1) ||
        emails.length!==ids.length || !subject || !template.includes("{{NAME}}") || !template.includes("{{LINK}}") ||
        !Number.isSafeInteger(scheduled) || scheduled<now+60000 || scheduled>now+7*86400000 ||
        !Number.isSafeInteger(deadline) || deadline<=scheduled || deadline>now+14*86400000)
      return error(c,"발송 대상·예약 시간·메일 내용을 확인해 주세요.");
    const recipients=[] as {id:number;name:string;email:string;link:string;expires:number}[];
    for (let i=0;i<ids.length;i++) {
      const row=db.prepare(`SELECT a.id,a.name,a.email,a.phone,a.status,a.token_hash,a.token_expires_at,
        e.primary_url AS link,e.status AS email_status FROM live_host_applicants a
        LEFT JOIN live_host_email_outbox e ON e.id=(SELECT MAX(id) FROM live_host_email_outbox WHERE applicant_id=a.id)
        WHERE a.id=?`).get(ids[i]) as any;
      const phone=String(row?.phone||"").replace(/\D/g,"");
      if (!row || row.status!=="info_requested" || !row.token_hash || !row.link || row.email_status!=="sent" ||
          !((phone.length===11&&phone.startsWith("010"))||(phone.length===12&&phone.startsWith("8210"))) ||
          row.email.toLowerCase()!==String(emails[i]).toLowerCase() ||
          db.prepare("SELECT 1 FROM blocked_emails WHERE email=?").get(row.email.toLowerCase()) ||
          db.prepare("SELECT 1 FROM live_host_email_outbox WHERE applicant_id=? AND subject=?").get(row.id,subject))
        return error(c,"대상 상태·연락처·중복 발송 여부가 변경됐습니다. 명단을 다시 확인해 주세요.",409);
      recipients.push({id:row.id,name:row.name,email:row.email,link:row.link,expires:row.token_expires_at});
    }
    if (b?.dry_run!==false) return c.json({count:recipients.length,recipients:recipients.map(({id,name,email})=>({id,name,email})),subject,body:template,scheduled_at:scheduled,deadline_at:deadline});
    db.transaction(() => {
      const extend=db.prepare("UPDATE live_host_applicants SET token_expires_at=?,updated_at=? WHERE id=? AND status='info_requested' AND token_hash IS NOT NULL");
      const insert=db.prepare(`INSERT INTO live_host_email_outbox(applicant_id,recipient,subject,body,primary_url,next_attempt,created_at)
        VALUES(?,?,?,?,?,?,?)`);
      for (const row of recipients) {
        if (row.expires<deadline && !extend.run(deadline,now,row.id).changes) throw new Error("정보 입력 상태가 변경됐습니다.");
        const message=template.replaceAll("{{NAME}}",row.name).replaceAll("{{LINK}}",row.link);
        insert.run(row.id,row.email,subject,message,row.link,scheduled,now);
      }
      db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_host_reminders_scheduled',?,?)")
        .run(c.get("user")!.id,JSON.stringify({ids,scheduled_at:scheduled,deadline_at:deadline}),now);
    })();
    return c.json({scheduled:recipients.length,scheduled_at:scheduled,deadline_at:deadline});
  });
}

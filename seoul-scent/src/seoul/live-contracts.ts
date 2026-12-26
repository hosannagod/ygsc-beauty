import type { Hono } from "hono";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { openDb, User } from "./db.js";
import { verifyPassword } from "./db.js";
import { deliverEmail, emailConfig } from "./email.js";

type DB = ReturnType<typeof openDb>;
type App = Hono<{ Variables: { user: User | null } }>;
const version = "live-host-2026-12-v2-samples10";
const sealReady = () => existsSync(join(process.cwd(), "documents", "company-seal.png"));
const sealHash = () => sealReady() ? createHash("sha256").update(readFileSync(join(process.cwd(), "documents", "company-seal.png"))).digest("hex") : "";
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const esc = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const kstDay = (at: number) => new Date(at + 9 * 3600_000).toISOString().slice(0, 10);
const contractEmail = (name: string, origin: string, payoutDay: number) => {
  const link = `${origin}/live/contract`;
  const payout = payoutDay === 0 ? "the last day of the following month" : `day ${payoutDay} of the following month`;
  return {
    subject: "[SEOUL SCENT] Your live commerce host agreement and next steps",
    body: `Hello ${name},\n\nThank you for applying to become a SEOUL SCENT live commerce host. We look forward to working together and achieving great results.\n\nYour 3-month host agreement is ready. Please sign in to review your details, broadcast schedule, and commission terms. The agreement begins on the day you sign. There is no fixed salary; commission starts at 15% of the selling price and may increase to 30% by mutual agreement. Confirmed commissions are settled on ${payout}.\n\nPlease review the agreement and reply to this email within 3 days of receiving it to let us know whether you would like to proceed. If you agree, please sign it using the link below.\n\nWhat happens next\n1. Review and sign your agreement using the link below.\n2. Choose 10 products for your first broadcasts and confirm your sample request. The broadcast guide will be available after you submit your selection.\n3. Our team reviews your selection and asks the suppliers to ship your samples.\n4. Once you receive the samples, go live on the agreed dates and fixed time slots, following the broadcast guide.\n\nReview and sign: ${link}\n\nPlease reply to this email if you have any questions.\nBest regards,\nSEOUL SCENT\nhosannagod@gmail.com`
  };
};
export function contractDates(signedAt: number) {
  const startsOn = kstDay(signedAt);
  const [year, month, day] = startsOn.split("-").map(Number);
  const after = new Date(Date.UTC(year, month - 1 + 3, Math.min(day, new Date(Date.UTC(year, month + 3, 0)).getUTCDate())));
  after.setUTCDate(after.getUTCDate() - 1);
  return { startsOn, endsOn: after.toISOString().slice(0, 10) };
}
function layout(title: string, body: string, script: string) {
  return `<!doctype html><html lang="ko"><head><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=1"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${esc(title)} · Seoul Scent</title><link rel="stylesheet" href="/assets/live-contracts.css"><script src="/assets/${script}" defer></script></head><body><header><a class="logo" href="/dashboard">SEOUL SCENT</a><span>LIVE COMMERCE DESK</span></header><main>${body}</main></body></html>`;
}
function documentPage(html: string, hashValue: string, back: string) {
  return `<!doctype html><html lang="ko"><head><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=1"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>라이브커머스 계약서 · Seoul Scent</title><link rel="stylesheet" href="/assets/live-contracts.css"></head><body><main><div class="heading"><a href="${back}">← 계약 관리로 돌아가기</a><span class="muted">인쇄 메뉴에서 PDF로 저장할 수 있습니다.</span></div>${html}<p class="muted small">${hashValue ? "계약 문서 SHA-256: " + esc(hashValue) : ""}</p></main></body></html>`;
}
function contractBody(s: any) {
  const address = [s.postal_code, s.shipping_address, s.address_detail].filter(Boolean).join(" ");
  return `<article class="contract"><div class="eyebrow">SEOUL SCENT · LIVE HOST AGREEMENT · ${version}</div><h1>라이브커머스 호스트 계약서</h1><p class="muted">Live Commerce Host Agreement</p><div class="callout">계약 기간: <b>호스트가 서명한 날부터 3개월 (서명 후 날짜 자동 확정)</b></div>
  <h2>계약 당사자 / Parties</h2><dl><dt>운영사</dt><dd>위세임(WESAME) · SEOUL SCENT<br>대표자 김은총 · 사업자등록번호 292-24-00401<br>경기도 화성시 병점구 효행로 1068, 6층 J213호(병점동, 리더스프라자)</dd><dt>호스트</dt><dd>${esc(s.legal_name)} · ${esc(s.email)}<br>${esc(s.shipping_phone)}<br>주소: ${esc(address)}</dd></dl>
  <h2>방송 조건 / Broadcast schedule</h2><p>합의한 고정 시간대에 주 3회 이상, 회당 최소 3시간 방송합니다. 호스트 방송 채널은 ${esc(s.platform_account)}이며 고정 가능 시간은 ${esc(s.fixed_schedule)}입니다. 일정 변경은 사전 협의합니다.</p><p class="en">At least three sessions per week, three hours each, at mutually agreed fixed times.</p>
  <h2>제품과 샘플 / Products and samples</h2><p>초기 샘플 제품 10개를 신청하고, 운영사가 공급 가능 여부를 확인해 출고 목록을 확정합니다. 제품별 수량과 반환이 불가능할 때 적용할 기준액은 출고 전 별첨으로 합의합니다. 샘플의 제3자 판매·양도는 금지합니다.</p><p class="en">The Host requests 10 sample products. The confirmed list, quantities and item-specific replacement values must be agreed in an annex before shipment. Samples may not be resold or transferred.</p>
  <h2>수익 배분 / Commission</h2><p><b>고정급은 없습니다.</b> 호스트 전용 링크를 통한 제품 판매가 기준 수익 배분율은 15%부터 시작하며, 성과와 상호 합의에 따라 최대 30%까지 조정할 수 있습니다. 취소·환불된 거래와 배송비는 수수료 산정에서 제외합니다. 확정 매출은 익월 ${Number(s.payout_day)===0?"말일":`${Number(s.payout_day)}일`}에 정산합니다. 세금 및 원천징수는 관계 법령에 따릅니다.</p><p class="en">There is no fixed salary. Commission starts at 15% of the product selling price through the Host's dedicated link and may rise to 30% by mutual agreement. Cancellations, refunds and shipping charges are excluded. Confirmed sales are settled on ${Number(s.payout_day)===0?"the last day":"day "+Number(s.payout_day)} of the following month, subject to applicable taxes.</p>
  <h2>방송 미이행과 샘플 반환 / Failure to broadcast</h2><p>정당한 사유 없이 합의한 방송을 시작하지 않거나 중단하면 운영사는 사유를 통지하고 시정을 요청합니다. 시정되지 않으면 반환 가능한 샘플을 요청일로부터 14일 이내 반송합니다. 반환할 수 없는 제품은 출고 전 합의한 별첨의 제품별 변상 기준액으로 정산합니다. 배송 지연·제품 하자·운영사 사유 및 불가항력은 호스트 미이행으로 보지 않습니다.</p><p class="en">If the Host fails to broadcast without good reason, the Company gives notice and an opportunity to remedy. Returnable samples must be sent back within 14 days of request. Unreturnable items are settled at values agreed before shipment. Company delays, product defects and force majeure are excluded.</p>
  <h2>콘텐츠와 배송 / Content and fulfilment</h2><p>호스트는 사실에 맞는 제품 정보와 필요한 광고 표시를 사용합니다. 구매자는 호스트 전용 링크로 주문하며, 운영사는 주문을 취합하고 브랜드사가 구매자에게 직접 배송합니다. 콘텐츠의 2차 이용은 별도 서면 합의가 필요합니다.</p><p class="en">The Host uses accurate claims and required ad disclosures. Orders are collected centrally and fulfilled directly by brands. Reuse of the Host's content requires separate written agreement.</p>
  <h2>해지와 개인정보 / Termination and privacy</h2><p>중대한 위반 시 서면 통지와 합리적인 시정 기회를 거쳐 해지할 수 있습니다. 개인정보는 계약·배송·정산 목적에 필요한 범위에서만 처리합니다.</p><p class="en">Material breach may lead to termination after written notice and a reasonable cure period. Personal data is used only for this agreement, shipment and settlement.</p>
  <h2>서명 / Signature</h2><dl><dt>운영사</dt><dd>위세임 · 대표 김은총<br>${sealReady()?`<span class="company-seal"><img src="/live/contract/company-seal" alt="위세임 인장" data-seal-sha256="${sealHash()}"></span>`:'인장 등록 전'}</dd><dt>호스트</dt><dd>본인 로그인과 비밀번호 재확인 후 서명</dd></dl><p class="muted small">계약 버전 ${version} · 서명 시각과 문서 해시는 별도로 보관됩니다.</p></article>`;
}
function signedCopy(unsignedHtml: string, signedAt: number, name: string, startsOn: string, endsOn: string, documentHash: string) {
  const period = '계약 기간: <b>호스트가 서명한 날부터 3개월 (서명 후 날짜 자동 확정)</b>';
  const signature = '<dd>본인 로그인과 비밀번호 재확인 후 서명</dd>';
  if (!unsignedHtml.includes(period) || !unsignedHtml.includes(signature)) throw new Error("계약서 원본의 서명란을 확인해 주세요.");
  const time = new Date(signedAt).toLocaleString("ko-KR", {timeZone:"Asia/Seoul"});
  return unsignedHtml
    .replace(period, `계약 기간: <b>${esc(startsOn)} ~ ${esc(endsOn)}</b> · 서명일 기준 3개월`)
    .replace(signature, `<dd><strong class="signature-name">${esc(name)}</strong><br>본인 확인 후 전자서명 · ${esc(time)} KST<br><span class="muted small">서명 대상 문서 SHA-256: ${esc(documentHash)}</span></dd>`);
}
export function initializeLiveContracts(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS live_host_contracts (
    applicant_id INTEGER PRIMARY KEY REFERENCES live_host_applicants(id), user_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled','signed')),
    snapshot_json TEXT NOT NULL, document_html TEXT NOT NULL, document_hash TEXT NOT NULL, terms_version TEXT NOT NULL,
    payout_day INTEGER NOT NULL, scheduled_at INTEGER NOT NULL, email_id INTEGER NOT NULL REFERENCES broadcast_email_outbox(id),
    signed_at INTEGER NOT NULL DEFAULT 0, starts_on TEXT NOT NULL DEFAULT '', ends_on TEXT NOT NULL DEFAULT '',
    signer_name TEXT NOT NULL DEFAULT '', signer_ip_hash TEXT NOT NULL DEFAULT '', signer_user_agent TEXT NOT NULL DEFAULT '',
    signed_html TEXT NOT NULL DEFAULT '', signed_hash TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL
  ); CREATE INDEX IF NOT EXISTS live_host_contract_user ON live_host_contracts(user_id);
  CREATE TABLE IF NOT EXISTS live_contract_sign_failures (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    failures INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0
  );`);
  const columns = new Set((db.prepare("PRAGMA table_info(live_host_contracts)").all() as {name:string}[]).map(x=>x.name));
  for (const name of ["signed_html", "signed_hash"])
    if (!columns.has(name)) db.exec(`ALTER TABLE live_host_contracts ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
}
export function registerLiveContracts(app: App, db: DB) {
  // Update only unsigned documents. Signed snapshots and their hashes remain immutable.
  db.transaction(()=>{
    const rows=db.prepare("SELECT applicant_id,document_html,email_id FROM live_host_contracts WHERE signed_at=0 AND terms_version='live-host-2026-12-v1'").all() as any[];
    for(const row of rows){
      const html=row.document_html.replaceAll('초기 제품 20개를 신청하고','초기 샘플 제품 10개를 신청하고').replaceAll('The Host requests 20 products.','The Host requests 10 sample products.').replaceAll('live-host-2026-12-v1',version);
      db.prepare("UPDATE live_host_contracts SET document_html=?,document_hash=?,terms_version=? WHERE applicant_id=? AND signed_at=0").run(html,hash(html),version,row.applicant_id);
      db.prepare("UPDATE broadcast_email_outbox SET body=replace(body,'Choose 20 products','Choose 10 products') WHERE id=? AND status='pending'").run(row.email_id);
    }
    db.prepare("UPDATE live_host_email_outbox SET body=replace(replace(body,'초기에는 20개 제품부터 시작합니다.','초기 샘플은 10개 제품을 지원합니다.'),'The initial allocation starts with 20 products.','The initial sample allocation is 10 products.') WHERE status='pending'").run();
  })();
  const admin = (c: any) => c.get("user")?.role === "admin";
  const forbidden = (c: any) => c.get("user") ? c.json({error:"접근 권한이 없습니다."},403) : c.redirect("/login");
  const list = () => db.prepare(`SELECT a.id,a.legal_name,a.email,a.postal_code,a.shipping_address,a.address_detail,a.fixed_schedule,a.platform,a.channel_url,
      u.id AS user_id,u.suspended_at,p.social_url,
      ct.status AS contract_status,ct.scheduled_at,ct.signed_at,ct.starts_on,ct.ends_on,ct.payout_day,
      e.status AS mail_status,e.sent_at,e.last_error AS mail_error
    FROM live_host_applicants a LEFT JOIN users u ON lower(u.email)=lower(a.email) AND u.role='influencer'
    LEFT JOIN influencer_profiles p ON p.user_id=u.id
    LEFT JOIN live_host_contracts ct ON ct.applicant_id=a.id LEFT JOIN broadcast_email_outbox e ON e.id=ct.email_id
    WHERE a.status='info_submitted' ORDER BY a.id`) .all() as any[];
  const own = (userId: number) => db.prepare(`SELECT ct.*,e.status AS mail_status FROM live_host_contracts ct
    JOIN broadcast_email_outbox e ON e.id=ct.email_id WHERE ct.user_id=?`).get(userId) as any;
  const byApplicant = (applicantId: number) => db.prepare("SELECT * FROM live_host_contracts WHERE applicant_id=?").get(applicantId) as any;
  const finalizedHtml = (row: any) => row.signed_at
    ? row.signed_html || signedCopy(row.document_html,row.signed_at,row.signer_name,row.starts_on,row.ends_on,row.document_hash)
    : row.document_html;
  app.get("/admin/live/contracts", c => admin(c) ? c.html(layout("호스트 계약 관리", `<div class="heading"><div><div class="eyebrow">SEOUL SCENT · LIVE DESK</div><h1>호스트 계약 관리</h1><p>정보 입력 완료 호스트의 발송·서명·계약 기간을 한곳에서 확인합니다.</p></div><div><a href="/admin/live">지원자 관리 ↗</a> · <a href="/admin/live/sample-requests">샘플 신청 보기 ↗</a></div></div><div id="contracts-root">불러오는 중…</div>`, "live-contracts-admin.js")) : forbidden(c));
  app.get("/api/work/admin/live/contracts", c => admin(c) ? c.json({hosts:list(),email_configured:emailConfig().configured,seal_ready:sealReady()}) : forbidden(c));
  app.post("/api/work/admin/live/contracts/send-test-email", async c => {
    const user = c.get("user");
    if (!user || user.role!=="admin" || user.id!==1 || user.email.toLowerCase()!=="hosannagod@gmail.com") return forbidden(c);
    const config = emailConfig();
    if (!config.configured) return c.json({error:"메일 발송 설정을 확인해 주세요."},503);
    const recent = db.prepare("SELECT 1 FROM admin_audit WHERE action='live_contract_test_email_sent' AND created_at>?").get(Date.now()-86400_000);
    if (recent) return c.json({error:"테스트 메일은 24시간에 한 번만 발송할 수 있습니다."},409);
    const message = contractEmail("Test Host",config.origin,0);
    const recipient = "hosannagod@gmail.com";
    const body = `[Test email] This preview does not create a host contract. The admin account at this address cannot sign the agreement.\n\n${message.body}`;
    try {
      const providerId = await deliverEmail({recipient,subject:`[TEST] ${message.subject}`,body,event_key:"live-host-contract:test",broadcast:true},process.env);
      db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_contract_test_email_sent',?,?)")
        .run(user.id,JSON.stringify({recipient,provider_id:providerId}),Date.now());
      return c.json({sent:true,recipient,provider_id:providerId});
    } catch (error) {
      return c.json({error:"테스트 메일 발송에 실패했습니다.",detail:error instanceof Error?error.message:"unknown"},502);
    }
  });
  app.post("/api/work/admin/live/contracts/refresh-pending-email", async c => {
    if (!admin(c)) return forbidden(c);
    const request = await c.req.json().catch(()=>null);
    const rows = db.prepare(`SELECT ct.applicant_id,a.legal_name,ct.payout_day,e.id AS email_id
      FROM live_host_contracts ct JOIN live_host_applicants a ON a.id=ct.applicant_id
      JOIN broadcast_email_outbox e ON e.id=ct.email_id
      WHERE ct.status='scheduled' AND e.status='pending' AND e.next_attempt>? AND e.event_key='live-host-contract:'||ct.applicant_id
      ORDER BY ct.applicant_id`).all(Date.now()) as {applicant_id:number;legal_name:string;payout_day:number;email_id:number}[];
    const ids = rows.map(row=>row.applicant_id);
    if (!rows.length) return c.json({error:"발송 전인 계약 메일이 없습니다."},409);
    const origin = emailConfig().origin;
    if (request?.confirm !== true) return c.json({count:rows.length,expected_ids:ids,...contractEmail(rows[0].legal_name,origin,rows[0].payout_day)});
    if (!Array.isArray(request?.expected_ids) || JSON.stringify(request.expected_ids)!==JSON.stringify(ids))
      return c.json({error:"발송 대상이 변경됐습니다. 다시 미리보기 해주세요."},409);
    const now = Date.now();
    db.transaction(()=>{
      const update = db.prepare("UPDATE broadcast_email_outbox SET subject=?,body=? WHERE id=? AND status='pending' AND next_attempt>?");
      for (const row of rows) {
        const message = contractEmail(row.legal_name,origin,row.payout_day);
        if (update.run(message.subject,message.body,row.email_id,now).changes!==1) throw new Error("계약 메일 상태가 변경됐습니다.");
      }
      db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_contract_email_refreshed',?,?)")
        .run(c.get("user")!.id,JSON.stringify({ids}),now);
    })();
    return c.json({updated:rows.length});
  });
  app.get("/admin/live/contracts/:id/document", c => {
    if(!admin(c))return forbidden(c);
    const id=Number(c.req.param("id"));if(!Number.isSafeInteger(id)||id<1)return c.notFound();
    const row=byApplicant(id);if(!row)return c.notFound();
    return c.html(documentPage(finalizedHtml(row),row.signed_hash||row.document_hash,"/admin/live/contracts"));
  });
  app.post("/api/work/admin/live/contracts/schedule", async c => {
    if (!admin(c)) return forbidden(c);
    const body=await c.req.json().catch(()=>null);
    const schedule=Number(body?.scheduled_at), day=Number(body?.payout_day), expected=body?.expected_ids;
    if (!Number.isSafeInteger(schedule)||schedule<Date.now()+5*60_000||schedule>Date.now()+30*86400_000||!Number.isInteger(day)||(day!==0&&(day<1||day>28)))
      return c.json({error:"발송 시간과 익월 정산일(말일 또는 1~28일)을 확인해 주세요."},400);
    const config=emailConfig();if(!config.configured)return c.json({error:"메일 발송 설정이 필요합니다."},503);
    if(body?.confirm===true && process.env.NODE_ENV==="production" && !sealReady())return c.json({error:"원본 회사 인장 파일을 등록한 뒤 계약서를 발송할 수 있습니다."},409);
    if(body?.confirm===true && body?.terms_approved!==true)return c.json({error:"계약서 전문과 발송 대상을 확인해 주세요."},400);
    const hosts=list().filter(x=>!x.contract_status && x.user_id && !x.suspended_at && x.legal_name && x.shipping_address && x.fixed_schedule);
    if (!hosts.length)return c.json({error:"발송 가능한 호스트가 없습니다."},409);
    if(hosts.some(h=>db.prepare("SELECT 1 FROM blocked_emails WHERE email=lower(?)").get(h.email)))return c.json({error:"발송 제외 이메일이 포함돼 있습니다."},409);
    const ids=hosts.map(x=>x.id);
    if (body?.confirm!==true)return c.json({count:hosts.length,hosts:hosts.map(x=>({id:x.id,name:x.legal_name,email:x.email})),scheduled_at:schedule,payout_day:day,expected_ids:ids,seal_ready:sealReady(),contract_preview:contractBody({...hosts[0],payout_day:day,shipping_phone:"등록된 번호",platform_account:"등록된 채널"})});
    if (!Array.isArray(expected)||JSON.stringify(expected)!==JSON.stringify(ids))return c.json({error:"대상 명단이 변경됐습니다. 다시 미리보기 해주세요."},409);
    const now=Date.now();
    db.transaction(()=>{
      for(const h of hosts){
        const snapshot={legal_name:h.legal_name,email:h.email,shipping_phone:"",postal_code:h.postal_code,shipping_address:h.shipping_address,address_detail:h.address_detail,platform_account:"",fixed_schedule:h.fixed_schedule,payout_day:day};
        const details=db.prepare("SELECT shipping_phone,platform_account FROM live_host_applicants WHERE id=?").get(h.id) as any;
        snapshot.shipping_phone=details.shipping_phone;snapshot.platform_account=details.platform_account;
        const documentHtml=contractBody(snapshot);
        const documentHash=hash(documentHtml);
        const {subject,body}=contractEmail(h.legal_name,config.origin,day);
        const result=db.prepare("INSERT INTO broadcast_email_outbox(user_id,event_key,recipient,subject,body,next_attempt,created_at) VALUES(?,?,?,?,?,?,?)")
          .run(h.user_id,`live-host-contract:${h.id}`,h.email,subject,body,schedule,now);
        db.prepare(`INSERT INTO live_host_contracts(applicant_id,user_id,snapshot_json,document_html,document_hash,terms_version,payout_day,scheduled_at,email_id,created_at)
          VALUES(?,?,?,?,?,?,?,?,?,?)`).run(h.id,h.user_id,JSON.stringify(snapshot),documentHtml,documentHash,version,day,schedule,result.lastInsertRowid,now);
      }
      db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_contracts_scheduled',?,?)")
        .run(c.get("user")!.id,JSON.stringify({ids,scheduled_at:schedule,payout_day:day}),now);
    })();
    return c.json({queued:hosts.length,scheduled_at:schedule});
  });
  app.get("/live/contract", c => {
    const u=c.get("user");if(!u)return c.redirect("/login?live=contract");
    if(u.role!=="influencer")return c.text("호스트 계정으로 로그인해 주세요.",403);
    return c.html(layout("호스트 계약서", `<div class="heading"><div><div class="eyebrow">SEOUL SCENT · HOST AGREEMENT</div><h1>내 라이브커머스 계약서</h1><p>계약 내용을 확인하고 본인 계정으로 서명해 주세요.</p></div><a href="/dashboard">내 워크스페이스 ↗</a></div><div id="contract-root">불러오는 중…</div>`, "live-contracts-host.js"));
  });
  app.get("/live/contract/company-seal", c => {
    const u=c.get("user");if(!u||!sealReady()||(u.role!=="admin" && !(u.role==="influencer" && own(u.id))))return c.notFound();
    c.header("Content-Type","image/png");c.header("Cache-Control","private, no-store");
    return c.body(readFileSync(join(process.cwd(),"documents","company-seal.png")));
  });
  app.get("/live/contract/document", c => {
    const u=c.get("user");if(!u||u.role!=="influencer")return forbidden(c);
    const row=own(u.id);if(!row)return c.notFound();
    return c.html(documentPage(finalizedHtml(row),row.signed_hash||row.document_hash,"/live/contract"));
  });
  app.get("/api/work/live/contract", c => {
    const u=c.get("user");if(!u||u.role!=="influencer")return c.json({error:"호스트 계정으로 로그인해 주세요."},403);
    const row=own(u.id);if(!row)return c.json({error:"발송된 계약서가 없습니다."},404);
    const snapshot=JSON.parse(row.snapshot_json);
    return c.json({contract:{...snapshot,document_hash:row.document_hash,signed_hash:row.signed_hash,mail_status:row.mail_status,signed_at:row.signed_at,starts_on:row.starts_on,ends_on:row.ends_on,signer_name:row.signer_name,html:finalizedHtml(row)}});
  });
  app.post("/api/work/live/contract/sign", async c => {
    const u=c.get("user");if(!u||u.role!=="influencer")return c.json({error:"호스트 계정으로 로그인해 주세요."},403);
    const row=own(u.id);if(!row)return c.json({error:"발송된 계약서가 없습니다."},404);
    if(row.signed_at)return c.json({error:"이미 서명한 계약서입니다."},409);
    if(row.mail_status!=="sent")return c.json({error:"계약서 메일 발송 후 서명할 수 있습니다."},409);
    const body=await c.req.json().catch(()=>null), snapshot=JSON.parse(row.snapshot_json);
    if(body?.terms_accepted!==true||body?.address_confirmed!==true||String(body?.legal_name||"").trim()!==snapshot.legal_name||!body?.password)
      return c.json({error:"계약 내용·주소를 확인하고 본명과 비밀번호를 입력해 주세요."},400);
    const attempts=db.prepare("SELECT failures,locked_until FROM live_contract_sign_failures WHERE user_id=?").get(u.id) as {failures:number;locked_until:number}|undefined;
    if(attempts && attempts.locked_until>Date.now())return c.json({error:"비밀번호 확인을 잠시 중단했습니다. 15분 뒤 다시 시도해 주세요."},429);
    const user=db.prepare("SELECT password_hash FROM users WHERE id=?").get(u.id) as any;
    if(!verifyPassword(String(body.password),user.password_hash)){
      const failures=(attempts?.failures||0)+1;
      db.prepare(`INSERT INTO live_contract_sign_failures(user_id,failures,locked_until) VALUES(?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET failures=excluded.failures,locked_until=excluded.locked_until`)
        .run(u.id,failures,failures>=5?Date.now()+15*60_000:0);
      return c.json({error:"비밀번호가 일치하지 않습니다."},403);
    }
    db.prepare("DELETE FROM live_contract_sign_failures WHERE user_id=?").run(u.id);
    const now=Date.now(), dates=contractDates(now);
    const signedHtml=signedCopy(row.document_html,now,snapshot.legal_name,dates.startsOn,dates.endsOn,row.document_hash);
    const signedHash=hash(signedHtml);
    const changed=db.transaction(()=>{
      const result=db.prepare(`UPDATE live_host_contracts SET status='signed',signed_at=?,starts_on=?,ends_on=?,signer_name=?,signer_ip_hash=?,signer_user_agent=?,signed_html=?,signed_hash=?
        WHERE applicant_id=? AND signed_at=0`).run(now,dates.startsOn,dates.endsOn,snapshot.legal_name,
          hash((c.req.header("CF-Connecting-IP")||c.req.header("X-Forwarded-For")||"").slice(0,100)),
          (c.req.header("User-Agent")||"").slice(0,300),signedHtml,signedHash,row.applicant_id);
      if(result.changes)db.prepare("INSERT INTO admin_audit(actor_id,target_user_id,action,note,created_at) VALUES(? ,?,'live_contract_signed',?,?)")
        .run(u.id,u.id,JSON.stringify({applicant_id:row.applicant_id,document_hash:row.document_hash,...dates}),now);
      return result.changes;
    })();
    if(!changed)return c.json({error:"이미 처리된 계약서입니다."},409);
    return c.json({success:true,...dates});
  });
}

import { saleUnitPrice, registerLiveProductSales } from "./live-product-sales.js";
import type { Hono } from "hono";
import { createHash, randomBytes } from "node:crypto";
import ExcelJS from "exceljs";
import type { openDb, User } from "./db.js";

type DB = ReturnType<typeof openDb>;
type App = Hono<{ Variables: { user: User | null } }>;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const escape = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (char) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
const id = (value: unknown) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;
const admin = (c: any) => c.get("user")?.role === "admin";
const fail = (c: any, message: string, status = 400) => c.json({ error: message }, status);
const json = async (c: any) => {
  const data = await c.req.json().catch(() => null);
  return data && typeof data === "object" && !Array.isArray(data) ? data : null;
};
const code = () => randomBytes(12).toString("base64url");
const shortCode = () => randomBytes(9).toString("base64url");
const privateToken = () => randomBytes(32).toString("base64url");
const bankAccount = { bank: "우리은행", account: "1005-003-148711", holder: "김은총(위세임)" };
const avatarImage = (value: unknown) => {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(String(value ?? ""));
  if (!match || match[2].length > 700_000) return null;
  const bytes = Buffer.from(match[2], "base64"), mime = match[1];
  const valid = bytes.length > 32 && bytes.length <= 500_000 && (
    mime === "image/jpeg" && bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])) ||
    mime === "image/png" && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
    mime === "image/webp" && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP");
  return valid ? { bytes, mime } : null;
};

export function initializeLiveCommerce(db: DB) {
  db.exec(`CREATE TABLE IF NOT EXISTS live_storefronts (
    id INTEGER PRIMARY KEY,
    applicant_id INTEGER NOT NULL UNIQUE REFERENCES live_host_applicants(id),
    ref_code TEXT NOT NULL UNIQUE,
    host_token_hash TEXT NOT NULL UNIQUE,
    commission_bps INTEGER NOT NULL DEFAULT 1500 CHECK(commission_bps BETWEEN 1500 AND 3000),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused')),
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS live_storefront_products (
    storefront_id INTEGER NOT NULL REFERENCES live_storefronts(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES live_products(id),
    PRIMARY KEY(storefront_id,product_id)
  );
  CREATE TABLE IF NOT EXISTS live_preview_products (
    product_id INTEGER PRIMARY KEY REFERENCES live_products(id),
    sort_order INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS live_host_avatars (
    storefront_id INTEGER PRIMARY KEY REFERENCES live_storefronts(id) ON DELETE CASCADE,
    mime_type TEXT NOT NULL,
    image_data BLOB NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS live_checkout_settings (
    id INTEGER PRIMARY KEY CHECK(id=1), support_phone TEXT NOT NULL DEFAULT '',
    shipping_ko TEXT NOT NULL DEFAULT '', shipping_en TEXT NOT NULL DEFAULT '', shipping_zh TEXT NOT NULL DEFAULT '',
    returns_ko TEXT NOT NULL DEFAULT '', returns_en TEXT NOT NULL DEFAULT '', returns_zh TEXT NOT NULL DEFAULT '',
    updated_at INTEGER NOT NULL DEFAULT 0
  );
  INSERT OR IGNORE INTO live_checkout_settings(id) VALUES(1);
  CREATE TABLE IF NOT EXISTS live_orders (
    id INTEGER PRIMARY KEY,
    order_code TEXT NOT NULL UNIQUE,
    storefront_id INTEGER NOT NULL REFERENCES live_storefronts(id),
    product_id INTEGER NOT NULL REFERENCES live_products(id),
    product_name TEXT NOT NULL, option_name TEXT NOT NULL DEFAULT '', quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 20),
    unit_price INTEGER NOT NULL CHECK(unit_price >= 0), shipping_fee INTEGER NOT NULL DEFAULT 0,
    total_amount INTEGER NOT NULL CHECK(total_amount >= 0), commission_bps INTEGER NOT NULL,
    recipient_name TEXT NOT NULL, recipient_phone TEXT NOT NULL, recipient_email TEXT NOT NULL DEFAULT '',
    postal_code TEXT NOT NULL, address TEXT NOT NULL, address_detail TEXT NOT NULL DEFAULT '',
    payment_status TEXT NOT NULL DEFAULT 'pending' CHECK(payment_status IN ('pending','virtual_account_waiting','paid','cancelled','refunded')),
    fulfillment_status TEXT NOT NULL DEFAULT 'new' CHECK(fulfillment_status IN ('new','preparing','shipped','delivered','cancelled')),
    carrier TEXT NOT NULL DEFAULT '', tracking_number TEXT NOT NULL DEFAULT '',
    paid_at INTEGER NOT NULL DEFAULT 0, settled_at INTEGER NOT NULL DEFAULT 0,
    settlement_reference TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS live_orders_storefront ON live_orders(storefront_id,created_at);
  CREATE INDEX IF NOT EXISTS live_orders_status ON live_orders(payment_status,fulfillment_status,created_at);
  CREATE TABLE IF NOT EXISTS live_order_items (
    id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES live_orders(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES live_products(id), supplier_id INTEGER NOT NULL REFERENCES live_suppliers(id),
    product_name TEXT NOT NULL, option_name TEXT NOT NULL DEFAULT '', quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 20),
    unit_price INTEGER NOT NULL CHECK(unit_price > 0)
  );
  CREATE INDEX IF NOT EXISTS live_order_items_product ON live_order_items(product_id);
  CREATE INDEX IF NOT EXISTS live_order_items_order ON live_order_items(order_id);
  CREATE TABLE IF NOT EXISTS live_payments (
    id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES live_orders(id),
    provider TEXT NOT NULL, provider_payment_key TEXT NOT NULL UNIQUE,
    method TEXT NOT NULL, status TEXT NOT NULL, approved_at INTEGER NOT NULL DEFAULT 0,
    virtual_account_bank TEXT NOT NULL DEFAULT '', virtual_account_number TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS live_demo_orders (
    id INTEGER PRIMARY KEY, order_code TEXT NOT NULL UNIQUE,
    storefront_id INTEGER NOT NULL REFERENCES live_storefronts(id),
    items_json TEXT NOT NULL, total_amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid')),
    created_at INTEGER NOT NULL, paid_at INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS live_demo_orders_storefront ON live_demo_orders(storefront_id,created_at);
  CREATE TABLE IF NOT EXISTS live_sessions (
    id INTEGER PRIMARY KEY,
    storefront_id INTEGER NOT NULL REFERENCES live_storefronts(id),
    platform TEXT NOT NULL DEFAULT '',
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    ended_source TEXT NOT NULL DEFAULT '' CHECK(ended_source IN ('','host_button','admin')),
    source TEXT NOT NULL DEFAULT 'host_button' CHECK(source IN ('host_button','admin')),
    CHECK(ended_at IS NULL OR ended_at >= started_at)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS live_sessions_one_open_per_host ON live_sessions(storefront_id) WHERE ended_at IS NULL;
  CREATE INDEX IF NOT EXISTS live_sessions_recent ON live_sessions(started_at DESC);`);
  const orderColumns = new Set((db.prepare("PRAGMA table_info(live_orders)").all() as { name: string }[]).map((row) => row.name));
  if (!orderColumns.has("shipping_consent_at")) db.exec("ALTER TABLE live_orders ADD COLUMN shipping_consent_at INTEGER NOT NULL DEFAULT 0");
  if (!orderColumns.has("buyer_name")) db.exec("ALTER TABLE live_orders ADD COLUMN buyer_name TEXT NOT NULL DEFAULT ''");
  if (!orderColumns.has("depositor_name")) db.exec("ALTER TABLE live_orders ADD COLUMN depositor_name TEXT NOT NULL DEFAULT ''");
  db.exec(`INSERT INTO live_order_items(order_id,product_id,supplier_id,product_name,option_name,quantity,unit_price)
    SELECT o.id,o.product_id,p.supplier_id,o.product_name,o.option_name,o.quantity,o.unit_price
    FROM live_orders o JOIN live_products p ON p.id=o.product_id
    WHERE p.supplier_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM live_order_items i WHERE i.order_id=o.id)`);
  const itemColumns = new Set((db.prepare("PRAGMA table_info(live_order_items)").all() as {name:string}[]).map(row=>row.name));
  for(const [name,definition] of [["carrier","TEXT NOT NULL DEFAULT ''"],["tracking_number","TEXT NOT NULL DEFAULT ''"],["fulfillment_status","TEXT NOT NULL DEFAULT 'new'"]]) if(!itemColumns.has(name)) db.exec(`ALTER TABLE live_order_items ADD COLUMN ${name} ${definition}`);
  const paymentColumns = new Set((db.prepare("PRAGMA table_info(live_payments)").all() as { name: string }[]).map((row) => row.name));
  if (!paymentColumns.has("bank_reference")) db.exec("ALTER TABLE live_payments ADD COLUMN bank_reference TEXT NOT NULL DEFAULT ''");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS live_payments_bank_reference ON live_payments(bank_reference) WHERE provider='manual_bank' AND bank_reference!=''");
  const storeColumns = new Set((db.prepare("PRAGMA table_info(live_storefronts)").all() as { name: string }[]).map((row) => row.name));
  if (!storeColumns.has("short_code")) db.exec("ALTER TABLE live_storefronts ADD COLUMN short_code TEXT");
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS live_storefronts_short_code ON live_storefronts(short_code)");
  const missingShort = db.prepare("SELECT id FROM live_storefronts WHERE short_code IS NULL").all() as { id: number }[];
  const setShort = db.prepare("UPDATE live_storefronts SET short_code=? WHERE id=?");
  for (const row of missingShort) setShort.run(shortCode(), row.id);
  const columns = new Set((db.prepare("PRAGMA table_info(live_products)").all() as { name: string }[]).map((row) => row.name));
  for (const [name, definition] of [
    ["name_zh", "TEXT NOT NULL DEFAULT ''"],
    ["description_ko", "TEXT NOT NULL DEFAULT ''"],
    ["quantity_tiers_json", "TEXT NOT NULL DEFAULT '[]'"],
    ["bundle_components_json", "TEXT NOT NULL DEFAULT '[]'"],
    ["gallery_product_ids_json", "TEXT NOT NULL DEFAULT '[]'"],
    ["brand_direct", "INTEGER NOT NULL DEFAULT 0"],
    ["live_price", "INTEGER"],
    ["description_en", "TEXT NOT NULL DEFAULT ''"],
    ["description_zh", "TEXT NOT NULL DEFAULT ''"],
    ["options_json", "TEXT NOT NULL DEFAULT '[]'"],
    ["shipping_fee", "INTEGER"],
  ]) if (!columns.has(name)) db.exec(`ALTER TABLE live_products ADD COLUMN ${name} ${definition}`);
}

function adminPage(tab: "storefronts" | "sessions" | "orders") {
  const title = tab === "storefronts" ? "판매 채널" : tab === "sessions" ? "방송 기록" : "주문·정산";
  const tabs = [["/admin/live", "호스트"], ["/admin/live/suppliers", "공급사"], ["/admin/live/products", "공급제품"], ["/admin/live/samples", "샘플 배정"], ["/admin/live/contracts", "계약 관리"], ["/admin/live/sample-requests", "샘플 신청"], ["/admin/live/storefronts", "판매 채널"], ["/admin/live/sessions", "방송 기록"], ["/admin/live/orders", "주문·정산"]];
  return `<!doctype html><html lang="ko"><head><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=1"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title} · Seoul Scent</title><link rel="stylesheet" href="/assets/live-desk.css"><link rel="stylesheet" href="/assets/live-catalog.css"><link rel="stylesheet" href="/assets/live-commerce.css"><script src="/assets/live-commerce.js" defer></script></head><body data-commerce-tab="${tab}"><div class="live-admin"><aside class="live-sidebar"><a class="live-logo" href="/dashboard">SEOUL SCENT<small>ADMIN WORKSPACE</small></a><nav><a href="/dashboard">◈ &nbsp; 대시보드</a><a href="/campaigns">▤ &nbsp; 캠페인 관리</a><a href="/admin/users">♧ &nbsp; 인플루언서·등급관리</a><a class="active" href="/admin/live">◉ &nbsp; 라이브커머스</a></nav></aside><main class="live-admin-main"><div class="live-admin-top"><span>운영사 워크스페이스 / LIVE DESK</span><a href="/dashboard">대시보드로 돌아가기 ↗</a></div><div class="live-admin-heading"><div><div class="live-eyebrow">SEOUL SCENT · LIVE COMMERCE</div><h1>${title}</h1><p>${tab === "storefronts" ? "호스트별 공유 링크와 판매 상품을 관리합니다." : tab === "sessions" ? "호스트가 시작·종료한 방송 시간을 KST 기준으로 확인합니다." : "모든 방송 채널의 주문·발주·수익 쉐어를 한곳에서 확인합니다."}</p></div><a class="commerce-index-link" href="/live/store" target="_blank" rel="noopener">공개 메인 페이지 보기 ↗</a></div><nav class="live-catalog-tabs" aria-label="라이브커머스 관리 메뉴">${tabs.map(([href, label]) => `<a href="${href}" class="${href.endsWith(`/${tab}`) ? "active" : ""}">${label}</a>`).join("")}</nav><div id="commerce-root"></div><p id="commerce-message" role="status"></p></main></div></body></html>`;
}

function shopPage(ref: string) {
  return `<!doctype html><html lang="en"><head><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=1"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Live Shop · Seoul Scent</title><link rel="stylesheet" href="/assets/live-commerce.css"><script src="/assets/live-commerce.js" defer></script></head><body data-commerce-tab="shop" data-ref="${escape(ref)}"><main id="commerce-root" class="commerce-shop"></main></body></html>`;
}
function storeIndexPage() {
  return `<!doctype html><html lang="en"><head><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=1"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Live Commerce · Seoul Scent</title><link rel="stylesheet" href="/assets/live-commerce.css"><script src="/assets/live-commerce.js" defer></script></head><body data-commerce-tab="index"><main id="commerce-root" class="commerce-shop"></main></body></html>`;
}
function hostPage(token: string) {
  return `<!doctype html><html lang="en"><head><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=1"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Host Desk · Seoul Scent</title><link rel="stylesheet" href="/assets/live-commerce.css"><script src="/assets/live-commerce.js" defer></script></head><body data-commerce-tab="host" data-token="${escape(token)}"><main id="commerce-root" class="commerce-shop"></main></body></html>`;
}
function demoPage(short: string) {
  return `<!doctype html><html lang="en"><head><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=1"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Live Shop Demo · Seoul Scent</title><link rel="stylesheet" href="/assets/live-commerce.css"><link rel="stylesheet" href="/assets/live-demo.css"><script src="/assets/live-demo.js" defer></script></head><body data-short="${escape(short)}"><main id="demo-root" class="commerce-shop"></main></body></html>`;
}

export function registerLiveCommerce(app: App, db: DB) {
  const saveAvatar = (storefrontId: number, avatar: NonNullable<ReturnType<typeof avatarImage>>) =>
    db.prepare(`INSERT INTO live_host_avatars(storefront_id,mime_type,image_data,updated_at) VALUES(?,?,?,?)
      ON CONFLICT(storefront_id) DO UPDATE SET mime_type=excluded.mime_type,image_data=excluded.image_data,updated_at=excluded.updated_at`)
      .run(storefrontId, avatar.mime, avatar.bytes, Date.now());
  for (const tab of ["storefronts", "sessions", "orders"] as const)
    app.get(`/admin/live/${tab}`, (c) => admin(c) ? c.html(adminPage(tab)) : c.get("user") ? fail(c, "접근 권한이 없습니다.", 403) : c.redirect("/login"));
  registerLiveProductSales(app, db);
  const storefronts = () => db.prepare(`SELECT s.*,h.name AS host_name,h.email AS host_email,h.platform,h.channel_url,h.status AS host_status,
    EXISTS(SELECT 1 FROM live_host_avatars a WHERE a.storefront_id=s.id) AS has_avatar,
    (SELECT COUNT(*) FROM live_storefront_products sp WHERE sp.storefront_id=s.id) AS product_count,
    (SELECT COUNT(*) FROM live_orders o WHERE o.storefront_id=s.id AND o.payment_status='paid') AS paid_orders,
    (SELECT COALESCE(SUM(total_amount-shipping_fee),0) FROM live_orders o WHERE o.storefront_id=s.id AND o.payment_status='paid') AS paid_sales,
    (SELECT COALESCE(SUM((total_amount-shipping_fee)*commission_bps/10000),0) FROM live_orders o WHERE o.storefront_id=s.id AND o.payment_status='paid' AND o.settled_at=0) AS unsettled_commission
    FROM live_storefronts s JOIN live_host_applicants h ON h.id=s.applicant_id ORDER BY h.name COLLATE NOCASE`).all();
  app.get("/api/work/admin/live/storefronts", (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    return c.json({
      hosts: db.prepare("SELECT id,name,email,platform,channel_url FROM live_host_applicants WHERE status='info_submitted' ORDER BY name COLLATE NOCASE").all(),
      storefronts: storefronts(),
      products: db.prepare("SELECT id,brand,name,name_en,name_zh,description_ko,description_en,quantity_tiers_json,bundle_components_json,gallery_product_ids_json,brand_direct,live_price,shipping_fee,stock_qty,supplier_id,status FROM live_products WHERE status='available' ORDER BY brand,name").all(),
      assignments: db.prepare("SELECT storefront_id,product_id FROM live_storefront_products ORDER BY storefront_id,product_id").all(),
      preview_candidates: db.prepare("SELECT id,brand,name,status FROM live_products WHERE category='화장품' ORDER BY brand,name").all(),
      preview_selection: db.prepare("SELECT product_id FROM live_preview_products ORDER BY sort_order").all(),
      preview_count: (db.prepare("SELECT COUNT(*) AS count FROM live_preview_products").get() as { count: number }).count,
      checkout_settings: db.prepare("SELECT * FROM live_checkout_settings WHERE id=1").get(),
      payment_ready: true,
    });
  });
  app.put("/api/work/admin/live/checkout-settings", async (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const b = await json(c);
    const value = (key: string, max: number) => typeof b?.[key] === "string" ? b[key].trim().slice(0, max) : "";
    const keys = ["shipping_ko", "shipping_en", "shipping_zh", "returns_ko", "returns_en", "returns_zh"];
    const values = keys.map((key) => value(key, 2000)), phone = value("support_phone", 50);
    if (values.some((item) => item.length < 10) || (phone && !/^[+\d\s()-]{8,25}$/.test(phone)))
      return fail(c, "한·영·중 배송 및 반품 조건을 입력해 주세요. 문의는 hosannagod@gmail.com으로 접수합니다.");
    db.prepare(`UPDATE live_checkout_settings SET support_phone=?,shipping_ko=?,shipping_en=?,shipping_zh=?,returns_ko=?,returns_en=?,returns_zh=?,updated_at=? WHERE id=1`)
      .run(phone,...values,Date.now());
    return c.json({ success: true });
  });
  app.post("/api/work/admin/live/storefronts/setup", (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const hosts = db.prepare(`SELECT h.id,h.name FROM live_host_applicants h
      WHERE h.status='info_submitted' AND NOT EXISTS (SELECT 1 FROM live_storefronts s WHERE s.applicant_id=h.id)
      ORDER BY h.id`).all() as { id: number; name: string }[];
    const created = db.transaction(() => {
      const insert = db.prepare("INSERT INTO live_storefronts(applicant_id,ref_code,short_code,host_token_hash,created_at,updated_at) VALUES(?,?,?,?,?,?)");
      const sample = db.prepare(`INSERT OR IGNORE INTO live_storefront_products(storefront_id,product_id)
        SELECT ?,a.product_id FROM live_sample_assignments a JOIN live_products p ON p.id=a.product_id
        WHERE a.applicant_id=? AND p.status='available' AND p.live_price>0 AND p.supplier_id IS NOT NULL`);
      const now = Date.now();
      return hosts.map((host) => {
        const ref = code(), short = shortCode(), token = privateToken();
        const storefrontId = Number(insert.run(host.id, ref, short, hash(token), now, now).lastInsertRowid);
        sample.run(storefrontId, host.id);
        return { id: storefrontId, host_name: host.name, public_url: `/s/${short}`, host_url: `/live/host/${token}` };
      });
    })();
    return c.json({ created, count: created.length });
  });
  app.post("/api/work/admin/live/storefronts/:id/rotate-short-link", (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const storefrontId = id(c.req.param("id"));
    if (!storefrontId) return fail(c, "판매 채널을 확인해 주세요.");
    const short = shortCode();
    const result = db.prepare("UPDATE live_storefronts SET short_code=?,updated_at=? WHERE id=?").run(short,Date.now(),storefrontId);
    return result.changes ? c.json({ public_url: `/s/${short}` }) : fail(c, "판매 채널을 찾을 수 없습니다.", 404);
  });
  app.post("/api/work/admin/live/storefronts/:id/rotate-host-link", (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const storefrontId = id(c.req.param("id"));
    if (!storefrontId) return fail(c, "판매 채널을 확인해 주세요.");
    const token = privateToken();
    const result = db.prepare("UPDATE live_storefronts SET host_token_hash=?,updated_at=? WHERE id=?")
      .run(hash(token), Date.now(), storefrontId);
    return result.changes ? c.json({ host_url: `/live/host/${token}` }) : fail(c, "판매 채널을 찾을 수 없습니다.", 404);
  });
  app.post("/api/work/admin/live/storefronts/:id/avatar", async (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const storefrontId = id(c.req.param("id")), b = await json(c);
    if (!storefrontId || !db.prepare("SELECT 1 FROM live_storefronts WHERE id=?").get(storefrontId)) return fail(c, "판매 채널을 찾을 수 없습니다.", 404);
    const avatar = avatarImage(b?.data_url);
    if (!avatar) return fail(c, "JPG·PNG·WebP 사진을 500KB 이하로 올려주세요.");
    saveAvatar(storefrontId, avatar);
    return c.json({ success: true });
  });
  app.delete("/api/work/admin/live/storefronts/:id/avatar", (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const storefrontId = id(c.req.param("id"));
    if (!storefrontId) return fail(c, "판매 채널을 확인해 주세요.");
    db.prepare("DELETE FROM live_host_avatars WHERE storefront_id=?").run(storefrontId);
    return c.json({ success: true });
  });
  app.post("/api/work/admin/live/preview-products", async (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const b = await json(c), ids = Array.isArray(b?.product_ids) ? b.product_ids.map(id) : [];
    if (!ids.length || ids.length > 100 || ids.some((value: number) => !value) || new Set(ids).size !== ids.length)
      return fail(c, "목업 제품 목록을 확인해 주세요.");
    const found = db.prepare(`SELECT COUNT(*) AS count FROM live_products WHERE category='화장품' AND id IN (${ids.map(() => "?").join(",")})`).get(...ids) as { count: number };
    if (found.count !== ids.length) return fail(c, "화장품으로 분류된 제품만 목업에 표시할 수 있습니다.", 409);
    db.transaction(() => {
      db.prepare("DELETE FROM live_preview_products").run();
      const insert = db.prepare("INSERT INTO live_preview_products(product_id,sort_order) VALUES(?,?)");
      ids.forEach((productId: number, index: number) => insert.run(productId, index));
    })();
    return c.json({ count: ids.length });
  });
  app.put("/api/work/admin/live/storefronts/:id/products", async (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const storefrontId = id(c.req.param("id")), b = await json(c);
    const ids = Array.isArray(b?.product_ids) ? b.product_ids.map(id) : [];
    if (!storefrontId || ids.length > 100 || ids.some((value: number) => !value) || new Set(ids).size !== ids.length)
      return fail(c, "판매 상품을 확인해 주세요.");
    if (!db.prepare("SELECT 1 FROM live_storefronts WHERE id=?").get(storefrontId)) return fail(c, "판매 채널을 찾을 수 없습니다.", 404);
    const eligible = db.prepare(`SELECT COUNT(*) AS count FROM live_products WHERE id IN (${ids.map(() => "?").join(",") || "NULL"})
      AND status='available' AND live_price>0 AND (stock_qty>0 OR brand_direct=1) AND shipping_fee>=0 AND supplier_id IS NOT NULL`).get(...ids) as { count: number };
    if (eligible.count !== ids.length) return fail(c, "공급사·판매가·재고·배송비가 확인된 공급 가능 제품만 배정할 수 있습니다.", 409);
    db.transaction(() => {
      db.prepare("DELETE FROM live_storefront_products WHERE storefront_id=?").run(storefrontId);
      const insert = db.prepare("INSERT INTO live_storefront_products(storefront_id,product_id) VALUES(?,?)");
      for (const productId of ids) insert.run(storefrontId, productId);
      db.prepare("UPDATE live_storefronts SET updated_at=? WHERE id=?").run(Date.now(), storefrontId);
    })();
    return c.json({ count: ids.length });
  });
  app.patch("/api/work/admin/live/storefronts/:id", async (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const storefrontId = id(c.req.param("id")), b = await json(c);
    const rate = Number(b?.commission_rate), status = String(b?.status ?? "");
    if (!storefrontId || !Number.isInteger(rate) || rate < 15 || rate > 30 || !["draft", "active", "paused"].includes(status))
      return fail(c, "수익 쉐어는 15~30%이고 상태는 초안·운영·중지 중 하나여야 합니다.");
    if (status === "active") {
      const settings = db.prepare("SELECT * FROM live_checkout_settings WHERE id=1").get() as Record<string, string>;
      if (!["shipping_ko","shipping_en","shipping_zh","returns_ko","returns_en","returns_zh"].every((key) => settings[key]))
        return fail(c, "한·영·중 배송·반품 조건을 먼저 등록해 주세요.", 409);
      const ready = db.prepare(`SELECT COUNT(*) AS count FROM live_storefront_products sp JOIN live_products p ON p.id=sp.product_id
        WHERE sp.storefront_id=? AND p.status='available' AND p.live_price>0 AND (p.stock_qty>0 OR p.brand_direct=1) AND p.shipping_fee>=0 AND p.supplier_id IS NOT NULL`).get(storefrontId) as { count: number };
      if (!ready.count) return fail(c, "공급사·판매가·재고·배송비가 확인된 상품을 먼저 배정해 주세요.", 409);
    }
    const result = db.prepare("UPDATE live_storefronts SET commission_bps=?,status=?,updated_at=? WHERE id=?")
      .run(rate * 100, status, Date.now(), storefrontId);
    return result.changes ? c.json({ success: true }) : fail(c, "판매 채널을 찾을 수 없습니다.", 404);
  });
  app.get("/api/live/stores", (c) => {
    const previewCount = (db.prepare("SELECT COUNT(*) AS count FROM live_preview_products").get() as { count: number }).count;
    const activeCount = (db.prepare(`SELECT COUNT(*) AS count FROM live_storefronts s WHERE s.status='active'
      AND EXISTS (SELECT 1 FROM live_storefront_products sp JOIN live_products p ON p.id=sp.product_id
        WHERE sp.storefront_id=s.id AND p.status='available' AND p.live_price>0 AND (p.stock_qty>0 OR p.brand_direct=1) AND p.shipping_fee>=0 AND p.supplier_id IS NOT NULL)`).get() as { count: number }).count;
    return c.json({ invite_only: true, preview_count: previewCount, checkout_ready: activeCount > 0, payment_method: "bank_transfer" });
  });
  app.get("/live/store", (c) => c.html(storeIndexPage()));
  app.get("/api/live/avatar/:ref", (c) => {
    const ref = c.req.param("ref");
    if (!/^[A-Za-z0-9_-]{16}$/.test(ref)) return c.notFound();
    const row = db.prepare(`SELECT a.mime_type,a.image_data FROM live_host_avatars a
      JOIN live_storefronts s ON s.id=a.storefront_id WHERE s.ref_code=?`).get(ref) as { mime_type: string; image_data: Buffer } | undefined;
    return row ? new Response(new Uint8Array(row.image_data), { headers: { "Content-Type": row.mime_type, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" } }) : c.notFound();
  });
  app.get("/api/live/store/:ref", (c) => {
    const ref = c.req.param("ref");
    if (!/^[A-Za-z0-9_-]{12}$/.test(ref)) return c.notFound();
    const storefront = db.prepare(`SELECT s.id,s.ref_code,s.short_code,s.status,h.name AS host_name,h.platform,
      EXISTS(SELECT 1 FROM live_host_avatars a WHERE a.storefront_id=s.id) AS has_avatar
      FROM live_storefronts s JOIN live_host_applicants h ON h.id=s.applicant_id WHERE s.short_code=?`).get(ref) as any;
    if (!storefront) return c.notFound();
    const products = db.prepare(`SELECT p.id,p.supplier_id,p.brand,p.name,p.name_en,p.name_zh,p.description_ko,p.description_en,p.description_zh,p.quantity_tiers_json,p.bundle_components_json,p.gallery_product_ids_json,p.brand_direct,p.options_json,p.retail_price,p.live_price,p.shipping_fee,p.stock_qty,p.product_url,(SELECT updated_at FROM live_product_photos ph WHERE ph.product_id=p.id) AS image_version
      FROM live_storefront_products sp JOIN live_products p ON p.id=sp.product_id
      WHERE sp.storefront_id=? AND p.status='available' AND p.live_price>0 AND (p.stock_qty>0 OR p.brand_direct=1) AND p.shipping_fee>=0 AND p.supplier_id IS NOT NULL ORDER BY p.brand,p.name`).all(storefront.id);
    const previewProducts = db.prepare(`SELECT p.id,p.brand,p.name,p.name_en,p.name_zh,p.volume FROM live_preview_products pp
      JOIN live_products p ON p.id=pp.product_id ORDER BY pp.sort_order`).all();
    const settings = db.prepare("SELECT shipping_ko,shipping_en,shipping_zh,returns_ko,returns_en,returns_zh FROM live_checkout_settings WHERE id=1").get();
    return c.json({ storefront: { ref_code: storefront.ref_code, short_code: storefront.short_code, status: storefront.status, host_name: storefront.host_name, platform: storefront.platform, has_avatar: Boolean(storefront.has_avatar) }, products, preview_products: previewProducts, checkout_ready: storefront.status === "active" && products.length > 0, payment_method: "bank_transfer", checkout_settings: settings });
  });
  app.get("/s/:ref", (c) => /^[A-Za-z0-9_-]{12}$/.test(c.req.param("ref")) && db.prepare("SELECT 1 FROM live_storefronts WHERE short_code=?").get(c.req.param("ref")) ? c.html(shopPage(c.req.param("ref"))) : c.notFound());
  app.get("/live/store/:ref", (c) => c.notFound());
  app.get("/d/:short", (c) => /^[A-Za-z0-9_-]{12}$/.test(c.req.param("short")) && db.prepare("SELECT 1 FROM live_storefronts WHERE short_code=?").get(c.req.param("short")) ? c.html(demoPage(c.req.param("short"))) : c.notFound());
  app.get("/api/live/demo/:short", (c) => {
    const short = c.req.param("short");
    if (!/^[A-Za-z0-9_-]{12}$/.test(short)) return c.notFound();
    const host = db.prepare(`SELECT s.id,s.short_code,h.name AS host_name,h.platform FROM live_storefronts s
      JOIN live_host_applicants h ON h.id=s.applicant_id WHERE s.short_code=?`).get(short) as any;
    if (!host) return c.notFound();
    const products = db.prepare(`SELECT p.id,p.brand,p.name,p.name_en,p.name_zh,p.volume,p.retail_price,p.product_url
      FROM live_preview_products pp JOIN live_products p ON p.id=pp.product_id ORDER BY pp.sort_order`).all() as any[];
    return c.json({ host: { name: host.host_name, platform: host.platform, short_code: host.short_code },
      products: products.map((p) => ({ ...p, volume: p.volume || p.name.match(/\d+(?:\.\d+)?\s?(?:ml|g|kg|L|매|개)/i)?.[0] || "", demo_price: p.retail_price > 0 ? p.retail_price : 10000 })), demo: true });
  });
  app.post("/api/live/demo/:short/orders", async (c) => {
    const short = c.req.param("short"), b = await json(c);
    if (!/^[A-Za-z0-9_-]{12}$/.test(short) || !Array.isArray(b?.items) || !b.items.length || b.items.length > 20 || b.agreed !== true)
      return fail(c, "체험 주문 상품과 동의를 확인해 주세요.");
    const store = db.prepare("SELECT id FROM live_storefronts WHERE short_code=?").get(short) as { id: number } | undefined;
    if (!store) return c.notFound();
    const ids = b.items.map((item: any) => id(item?.product_id));
    const quantities = b.items.map((item: any) => Number(item?.quantity));
    if (ids.some((value: number) => !value) || new Set(ids).size !== ids.length || quantities.some((value: number) => !Number.isInteger(value) || value < 1 || value > 10))
      return fail(c, "체험 주문 수량을 확인해 주세요.");
    const found = db.prepare(`SELECT p.id,p.brand,p.name,p.retail_price FROM live_preview_products pp JOIN live_products p ON p.id=pp.product_id
      WHERE p.id IN (${ids.map(() => "?").join(",")})`).all(...ids) as any[];
    if (found.length !== ids.length) return fail(c, "체험 상품 목록이 변경되었습니다.", 409);
    const items = ids.map((productId: number, index: number) => {
      const p = found.find((row) => row.id === productId)!;
      return { product_id: productId, brand: p.brand, name: p.name, quantity: quantities[index], demo_price: p.retail_price > 0 ? p.retail_price : 10000 };
    });
    const total = items.reduce((sum: number, item: any) => sum + item.demo_price * item.quantity, 0);
    const orderCode = `DEMO-${randomBytes(12).toString("hex").toUpperCase()}`, now = Date.now();
    db.prepare("INSERT INTO live_demo_orders(order_code,storefront_id,items_json,total_amount,created_at) VALUES(?,?,?,?,?)")
      .run(orderCode,store.id,JSON.stringify(items),total,now);
    return c.json({ order_code: orderCode, status: "pending", total_amount: total, status_url: `/d/order/${orderCode}` }, 201);
  });
  app.get("/api/live/demo/orders/:code", (c) => {
    const orderCode = c.req.param("code");
    if (!/^DEMO-[A-F0-9]{24}$/.test(orderCode)) return c.notFound();
    const order = db.prepare(`SELECT o.order_code,o.items_json,o.total_amount,o.status,o.created_at,o.paid_at,s.short_code,h.name AS host_name
      FROM live_demo_orders o JOIN live_storefronts s ON s.id=o.storefront_id JOIN live_host_applicants h ON h.id=s.applicant_id
      WHERE o.order_code=?`).get(orderCode) as any;
    return order ? c.json({ order: { ...order, items: JSON.parse(order.items_json), items_json: undefined }, demo: true }) : c.notFound();
  });
  app.post("/api/live/demo/orders/:code/pay", (c) => {
    const orderCode = c.req.param("code");
    if (!/^DEMO-[A-F0-9]{24}$/.test(orderCode)) return c.notFound();
    const now = Date.now();
    const result = db.prepare("UPDATE live_demo_orders SET status='paid',paid_at=? WHERE order_code=? AND status='pending'").run(now,orderCode);
    return result.changes ? c.json({ success: true, simulated: true }) : fail(c, "이미 완료되었거나 없는 체험 주문입니다.", 409);
  });
  app.get("/d/order/:code", (c) => /^DEMO-[A-F0-9]{24}$/.test(c.req.param("code")) ? c.html(demoPage(c.req.param("code"))) : c.notFound());
  app.post("/api/live/store/:ref/orders", async (c) => {
    const ref = c.req.param("ref"), b = await json(c);
    if (!/^[A-Za-z0-9_-]{12}$/.test(ref) || !b) return fail(c, "주문 정보를 확인해 주세요.");
    let requested = Array.isArray(b.items) ? b.items : [{ product_id: b.product_id, option_name: b.option_name, quantity: b.quantity }];
    const field = (key: string, max: number) => typeof b[key] === "string" ? b[key].trim().slice(0, max) : "";
    const recipient = field("recipient_name", 100), phone = field("recipient_phone", 50), email = field("recipient_email", 254);
    const postal = field("postal_code", 15), address = field("address", 300), detail = field("address_detail", 150), depositor = field("depositor_name", 100);
    if (!requested.length || requested.length > 20 || !recipient || !/^[+\d\s()-]{8,25}$/.test(phone) ||
      !/^[0-9-]{5,15}$/.test(postal) || !address || !depositor || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || b.agreed !== true)
      return fail(c, "수령인·연락처·이메일·주소·입금자명과 주문 동의를 확인해 주세요. / Please check your recipient, phone, email, address, depositor name and consent.");
    const buyer = field("buyer_name",100) || recipient;
    if (buyer !== depositor) return fail(c, "입금자명과 주문자명은 같아야 합니다. / The depositor name must match the buyer name.");
    const store = db.prepare("SELECT id,status,commission_bps FROM live_storefronts WHERE short_code=?").get(ref) as { id: number; status: string; commission_bps: number } | undefined;
    if (!store || store.status !== "active") return fail(c, "이 판매 채널은 아직 주문을 받지 않습니다.", 409);
    // Replace a complete set of distinct single products with its assigned set SKU.
    if(requested.every((item:any)=>!item.option_name&&Number.isInteger(item.quantity)&&item.quantity>=1&&item.quantity<=20)&&new Set(requested.map((item:any)=>item.product_id)).size===requested.length){
      const bundles=db.prepare(`SELECT p.id,p.bundle_components_json FROM live_products p JOIN live_storefront_products sp ON sp.product_id=p.id WHERE sp.storefront_id=? AND p.status='available' AND p.live_price>0 AND (p.stock_qty>0 OR p.brand_direct=1) AND p.bundle_components_json!='[]'`).all(store.id) as any[];
      for(const bundle of bundles){const parts=JSON.parse(bundle.bundle_components_json) as number[];if(parts.length<2)continue;
        const quantity=Math.min(...parts.map(product_id=>Number(requested.find((item:any)=>item.product_id===product_id)?.quantity||0)));
        if(!quantity)continue;const existing=requested.find((item:any)=>item.product_id===bundle.id);
        if(quantity+(existing?.quantity||0)>20)continue;
        requested=requested.map((item:any)=>parts.includes(item.product_id)?{...item,quantity:item.quantity-quantity}:item).filter((item:any)=>item.quantity>0);
        if(existing)existing.quantity+=quantity;else requested.push({product_id:bundle.id,quantity});
      }
    }
    const productQuery = db.prepare(`SELECT p.id,p.supplier_id,p.name,p.name_en,p.live_price,p.shipping_fee,p.stock_qty,p.options_json,p.quantity_tiers_json,p.bundle_components_json,p.gallery_product_ids_json,p.brand_direct FROM live_products p
      JOIN live_storefront_products sp ON sp.product_id=p.id WHERE sp.storefront_id=? AND p.id=? AND p.status='available'
      AND p.live_price>0 AND (p.stock_qty>0 OR p.brand_direct=1) AND p.shipping_fee>=0 AND p.supplier_id IS NOT NULL`);
    const reservedQuery = db.prepare(`SELECT COALESCE(SUM(i.quantity),0) AS count FROM live_order_items i
      JOIN live_orders o ON o.id=i.order_id WHERE i.product_id=? AND o.payment_status IN ('pending','paid')`);
    const lines: { product: any; option: string; quantity: number }[] = [];
    const requestedByProduct = new Map<number, number>(), seen = new Set<string>();
    for (const item of requested) {
      const productId = id(item?.product_id), quantity = Number(item?.quantity);
      const option = typeof item?.option_name === "string" ? item.option_name.trim().slice(0, 100) : "";
      if (!productId || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 || seen.has(`${productId}:${option}`))
        return fail(c, "상품·옵션·수량을 확인해 주세요.");
      seen.add(`${productId}:${option}`);
      const product = productQuery.get(store.id,productId) as any;
      if (!product) return fail(c, "판매 가능한 상품을 찾을 수 없습니다.", 409);
      let options: string[] = []; try { options = JSON.parse(product.options_json || "[]"); } catch {}
      if ((options.length && !options.includes(option)) || (!options.length && option)) return fail(c, "상품 옵션을 다시 선택해 주세요.");
      lines.push({ product, option, quantity });
      requestedByProduct.set(productId,(requestedByProduct.get(productId) || 0) + quantity);
    }
    for (const [productId, quantity] of requestedByProduct) {
      const product = lines.find((line) => line.product.id === productId)!.product;
      const reserved = reservedQuery.get(productId) as { count: number };
      if (!product.brand_direct && quantity > product.stock_qty - reserved.count) return fail(c, "주문 가능한 재고가 부족합니다.", 409);
    }
    if (lines.some(line => line.product.brand_direct) && b.shipping_consent !== true) return fail(c,"브랜드사 배송을 위한 정보 제공에 동의해 주세요. / Please consent to sharing delivery details with the brands.");
    const now = Date.now(), orderCode = `LC-${randomBytes(12).toString("hex").toUpperCase()}`;
    const shippingBySupplier = new Map<number, number>();
    for (const { product } of lines) shippingBySupplier.set(product.supplier_id,Math.max(shippingBySupplier.get(product.supplier_id) || 0,product.shipping_fee));
    const shippingFee = [...shippingBySupplier.values()].reduce((sum, fee) => sum + fee, 0);
    const unitPrice = (line: typeof lines[number]) => saleUnitPrice(line.product, requestedByProduct.get(line.product.id)!);
    const total = lines.reduce((sum, line) => sum + unitPrice(line) * line.quantity, shippingFee);
    const first = lines[0];
    db.transaction(() => {
      const result = db.prepare(`INSERT INTO live_orders(order_code,storefront_id,product_id,product_name,option_name,quantity,unit_price,shipping_fee,total_amount,commission_bps,
        recipient_name,recipient_phone,recipient_email,postal_code,address,address_detail,depositor_name,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(orderCode,store.id,first.product.id,lines.length > 1 ? `${first.product.name} 외 ${lines.length - 1}종` : first.product.name,first.option,first.quantity,unitPrice(first),shippingFee,total,store.commission_bps,
          recipient,phone,email,postal,address,detail,depositor,now,now);
      db.prepare("UPDATE live_orders SET buyer_name=?,shipping_consent_at=? WHERE id=?").run(buyer,b.shipping_consent===true?now:0,result.lastInsertRowid);
      const addLine = db.prepare("INSERT INTO live_order_items(order_id,product_id,supplier_id,product_name,option_name,quantity,unit_price) VALUES(?,?,?,?,?,?,?)");
      for (const line of lines) addLine.run(result.lastInsertRowid,line.product.id,line.product.supplier_id,line.product.name,line.option,line.quantity,unitPrice(line));
      db.prepare(`INSERT INTO live_payments(order_id,provider,provider_payment_key,method,status,virtual_account_bank,virtual_account_number,created_at,updated_at)
        VALUES(?,'manual_bank',?,'bank_transfer','awaiting_deposit',?,?,?,?)`).run(result.lastInsertRowid,orderCode,bankAccount.bank,bankAccount.account,now,now);
    })();
    return c.json({ order_code: orderCode, status: "pending", total_amount: total, bank: bankAccount, status_url: `/live/order/${orderCode}` }, 201);
  });
  app.get("/api/live/orders/:code", (c) => {
    const orderCode = c.req.param("code");
    if (!/^LC-[A-F0-9]{24}$/.test(orderCode)) return c.notFound();
    const row = db.prepare(`SELECT o.id,o.order_code,o.product_name,o.option_name,o.quantity,o.shipping_fee,o.total_amount,o.depositor_name,o.buyer_name,o.payment_status,o.fulfillment_status,o.created_at,
      s.short_code,h.name AS host_name FROM live_orders o JOIN live_storefronts s ON s.id=o.storefront_id
      JOIN live_host_applicants h ON h.id=s.applicant_id WHERE o.order_code=?`).get(orderCode) as any;
    if (!row) return c.notFound();
    const items = db.prepare("SELECT i.product_name,p.name_en,i.option_name,i.quantity,i.unit_price,i.carrier,i.tracking_number,i.fulfillment_status FROM live_order_items i JOIN live_products p ON p.id=i.product_id WHERE i.order_id=? ORDER BY i.id").all(row.id);
    return c.json({ order: { ...row, id: undefined, items }, bank: row.payment_status === "pending" ? bankAccount : null });
  });
  app.get("/live/order/:code", (c) => /^LC-[A-F0-9]{24}$/.test(c.req.param("code")) ? c.html(`<!doctype html><html lang="ko"><head><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=1"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>주문 확인 · Seoul Scent</title><link rel="stylesheet" href="/assets/live-commerce.css"><script src="/assets/live-commerce.js" defer></script></head><body data-commerce-tab="receipt" data-order="${escape(c.req.param("code"))}"><main id="commerce-root" class="commerce-shop"></main></body></html>`) : c.notFound());
  app.get("/live/payment-preview", (c) => c.html(`<!doctype html><html lang="ko"><head><link rel="icon" type="image/svg+xml" href="/assets/favicon.svg?v=1"><link rel="icon" type="image/x-icon" href="/favicon.ico"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>계좌이체 화면 미리보기 · Seoul Scent</title><link rel="stylesheet" href="/assets/live-commerce.css"><script src="/assets/live-commerce.js" defer></script></head><body data-commerce-tab="receipt-preview"><main id="commerce-root" class="commerce-shop"></main></body></html>`));
  const hostByToken = (token: string) => /^[A-Za-z0-9_-]{43}$/.test(token)
    ? db.prepare(`SELECT s.id,s.ref_code,s.short_code,s.status,s.commission_bps,h.name AS host_name,h.platform,
      EXISTS(SELECT 1 FROM live_host_avatars a WHERE a.storefront_id=s.id) AS has_avatar
      FROM live_storefronts s JOIN live_host_applicants h ON h.id=s.applicant_id WHERE s.host_token_hash=?`).get(hash(token)) as any
    : null;
  app.get("/api/live/host/:token", (c) => {
    const storefront = hostByToken(c.req.param("token"));
    if (!storefront) return c.notFound();
    const stats = db.prepare(`SELECT COUNT(*) AS paid_orders,COALESCE(SUM(total_amount-shipping_fee),0) AS sales,
      COALESCE(SUM((total_amount-shipping_fee)*commission_bps/10000),0) AS commission
      FROM live_orders WHERE storefront_id=? AND payment_status='paid'`).get(storefront.id);
    const sessions = db.prepare(`SELECT id,platform,started_at,ended_at,source,ended_source FROM live_sessions
      WHERE storefront_id=? ORDER BY started_at DESC LIMIT 30`).all(storefront.id);
    return c.json({ host: { name: storefront.host_name, short_code: storefront.short_code, ref_code: storefront.ref_code, status: storefront.status, commission_rate: storefront.commission_bps / 100, has_avatar: Boolean(storefront.has_avatar) }, stats, sessions });
  });
  app.get("/live/host/:token", (c) => /^[A-Za-z0-9_-]{43}$/.test(c.req.param("token")) ? c.html(hostPage(c.req.param("token"))) : c.notFound());
  app.post("/api/live/host/:token/avatar", async (c) => {
    const storefront = hostByToken(c.req.param("token"));
    if (!storefront) return c.notFound();
    const b = await json(c);
    if (b?.consent !== true) return fail(c, "Please confirm that you may use this photo publicly.");
    const avatar = avatarImage(b?.data_url);
    if (!avatar) return fail(c, "Please upload a JPG, PNG or WebP photo under 500 KB.");
    saveAvatar(storefront.id, avatar);
    return c.json({ success: true });
  });
  app.post("/api/live/host/:token/sessions/start", (c) => {
    const storefront = hostByToken(c.req.param("token"));
    if (!storefront) return c.notFound();
    if (storefront.status === "paused") return fail(c, "This host shop is paused.", 409);
    const now = Date.now();
    const result = db.prepare(`INSERT INTO live_sessions(storefront_id,platform,started_at)
      SELECT ?,?,? WHERE NOT EXISTS (SELECT 1 FROM live_sessions WHERE storefront_id=? AND ended_at IS NULL)`)
      .run(storefront.id, String(storefront.platform || "").slice(0, 80), now, storefront.id);
    return result.changes ? c.json({ id: Number(result.lastInsertRowid), started_at: now }) : fail(c, "A broadcast is already in progress.", 409);
  });
  app.post("/api/live/host/:token/sessions/stop", (c) => {
    const storefront = hostByToken(c.req.param("token"));
    if (!storefront) return c.notFound();
    const now = Date.now();
    const result = db.prepare(`UPDATE live_sessions SET ended_at=?,ended_source='host_button'
      WHERE storefront_id=? AND ended_at IS NULL`).run(now, storefront.id);
    return result.changes ? c.json({ ended_at: now }) : fail(c, "No broadcast is in progress.", 409);
  });
  app.get("/api/work/admin/live/sessions", (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const sessions = db.prepare(`SELECT l.id,l.storefront_id,l.platform,l.started_at,l.ended_at,l.source,l.ended_source,
      h.name AS host_name,h.email AS host_email,h.channel_url,s.ref_code
      FROM live_sessions l JOIN live_storefronts s ON s.id=l.storefront_id
      JOIN live_host_applicants h ON h.id=s.applicant_id ORDER BY l.started_at DESC LIMIT 2000`).all();
    return c.json({ sessions, active_count: db.prepare("SELECT COUNT(*) AS count FROM live_sessions WHERE ended_at IS NULL").get() });
  });
  app.get("/api/work/admin/live/sessions.xlsx", async (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const rows = db.prepare(`SELECT l.platform,l.started_at,l.ended_at,l.ended_source,h.name AS host_name,h.email AS host_email
      FROM live_sessions l JOIN live_storefronts s ON s.id=l.storefront_id
      JOIN live_host_applicants h ON h.id=s.applicant_id ORDER BY l.started_at DESC`).all() as any[];
    const workbook = new ExcelJS.Workbook(), sheet = workbook.addWorksheet("Broadcasts");
    sheet.columns = ["호스트", "이메일", "플랫폼", "방송 시작 (KST)", "방송 종료 (KST)", "방송 시간 (분)", "종료 방식"].map((header) => ({ header, width: 24 }));
    const kst = (at: number) => new Date(at).toLocaleString("sv-SE", { timeZone: "Asia/Seoul", hour12: false });
    for (const row of rows) sheet.addRow([row.host_name, row.host_email, row.platform, kst(row.started_at), row.ended_at ? kst(row.ended_at) : "진행 중", row.ended_at ? Math.floor((row.ended_at - row.started_at) / 60000) : "", row.ended_source === "admin" ? "관리자 종료" : row.ended_at ? "호스트 종료" : ""]);
    const buffer = await workbook.xlsx.writeBuffer();
    return new Response(buffer as any, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": "attachment; filename=seoul-scent-live-sessions.xlsx" } });
  });
  app.post("/api/work/admin/live/sessions/:id/stop", (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const sessionId = id(c.req.param("id"));
    if (!sessionId) return fail(c, "방송 기록을 확인해 주세요.");
    const now = Date.now();
    const changed = db.transaction(() => {
      const result = db.prepare(`UPDATE live_sessions SET ended_at=?,ended_source='admin'
        WHERE id=? AND ended_at IS NULL`).run(now, sessionId);
      if (result.changes) db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_session_admin_stop',?,?)")
        .run(c.get("user")!.id, JSON.stringify({ session_id: sessionId }), now);
      return result.changes;
    })();
    return changed ? c.json({ ended_at: now }) : fail(c, "진행 중인 방송 기록을 찾을 수 없습니다.", 409);
  });
  app.get("/api/work/admin/live/orders", (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const rows = db.prepare(`SELECT o.*,h.name AS host_name,s.ref_code,p.brand,su.name AS supplier_name,pay.bank_reference,
      (SELECT json_group_array(json_object('id',i.id,'carrier',i.carrier,'tracking_number',i.tracking_number,'fulfillment_status',i.fulfillment_status,'product_name',i.product_name,'option_name',i.option_name,'quantity',i.quantity,'unit_price',i.unit_price,'supplier_name',si.name))
       FROM live_order_items i LEFT JOIN live_suppliers si ON si.id=i.supplier_id WHERE i.order_id=o.id) AS items_json
      FROM live_orders o JOIN live_storefronts s ON s.id=o.storefront_id
      JOIN live_host_applicants h ON h.id=s.applicant_id JOIN live_products p ON p.id=o.product_id
      LEFT JOIN live_suppliers su ON su.id=p.supplier_id LEFT JOIN live_payments pay ON pay.order_id=o.id AND pay.provider='manual_bank'
      ORDER BY o.id DESC LIMIT 1000`).all();
    return c.json({ orders: rows, suppliers: db.prepare("SELECT id,name FROM live_suppliers ORDER BY name").all(), summary: db.prepare(`SELECT COUNT(*) AS orders,
      COALESCE(SUM(CASE WHEN payment_status='paid' THEN total_amount-shipping_fee ELSE 0 END),0) AS sales,
      COALESCE(SUM(CASE WHEN payment_status='paid' AND settled_at=0 THEN (total_amount-shipping_fee)*commission_bps/10000 ELSE 0 END),0) AS unsettled_commission
      FROM live_orders`).get() });
  });
  app.get("/api/work/admin/live/demo-orders", (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    return c.json({ orders: db.prepare(`SELECT o.order_code,o.items_json,o.total_amount,o.status,o.created_at,o.paid_at,h.name AS host_name,s.short_code
      FROM live_demo_orders o JOIN live_storefronts s ON s.id=o.storefront_id JOIN live_host_applicants h ON h.id=s.applicant_id
      ORDER BY o.id DESC LIMIT 200`).all() });
  });
  app.post("/api/work/admin/live/orders/:id/confirm-payment", async (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const orderId = id(c.req.param("id")), b = await json(c);
    const amount = Number(b?.confirmed_amount), depositor = String(b?.depositor_name ?? "").trim().slice(0, 100);
    const reference = String(b?.bank_reference ?? "").trim().slice(0, 120);
    if (!orderId || !Number.isSafeInteger(amount) || amount <= 0 || !depositor || reference.length < 3)
      return fail(c, "실제 입금액·입금자명·은행 거래 참조를 입력해 주세요.");
    const order = db.prepare("SELECT total_amount,depositor_name,payment_status FROM live_orders WHERE id=?").get(orderId) as any;
    if (!order || order.payment_status !== "pending") return fail(c, "입금 대기 주문을 찾을 수 없습니다.", 409);
    if (amount !== order.total_amount || depositor !== order.depositor_name) return fail(c, "입금액 또는 입금자명이 주문 내용과 다릅니다.", 409);
    if (db.prepare("SELECT 1 FROM live_payments WHERE provider='manual_bank' AND bank_reference=?").get(reference))
      return fail(c, "이미 다른 주문에 사용된 은행 거래 참조입니다.", 409);
    const now = Date.now();
    let changed = 0;
    try {
      changed = db.transaction(() => {
        const result = db.prepare("UPDATE live_orders SET payment_status='paid',paid_at=?,updated_at=? WHERE id=? AND payment_status='pending'").run(now,now,orderId);
        if (result.changes) {
          db.prepare("UPDATE live_payments SET status='confirmed',bank_reference=?,approved_at=?,updated_at=? WHERE order_id=? AND provider='manual_bank'").run(reference,now,now,orderId);
          db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_order_bank_confirm',?,?)")
            .run(c.get("user")!.id,JSON.stringify({ order_id: orderId, amount, depositor, reference }),now);
        }
        return result.changes;
      })();
    } catch { return fail(c, "은행 거래 참조가 이미 사용되었거나 입금 확인을 저장할 수 없습니다.", 409); }
    return changed ? c.json({ success: true }) : fail(c, "이미 처리된 주문입니다.", 409);
  });
  app.post("/api/work/admin/live/orders/:id/cancel", async (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const orderId = id(c.req.param("id")), b = await json(c), reason = String(b?.reason ?? "").trim().slice(0, 300);
    if (!orderId || reason.length < 3) return fail(c, "취소 사유를 입력해 주세요.");
    const now = Date.now();
    const changed = db.transaction(() => {
      const result = db.prepare("UPDATE live_orders SET payment_status='cancelled',fulfillment_status='cancelled',updated_at=? WHERE id=? AND payment_status='pending'").run(now,orderId);
      if (result.changes) {
        db.prepare("UPDATE live_payments SET status='cancelled',updated_at=? WHERE order_id=? AND provider='manual_bank'").run(now,orderId);
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_order_cancel',?,?)").run(c.get("user")!.id,JSON.stringify({ order_id: orderId, reason }),now);
      }
      return result.changes;
    })();
    return changed ? c.json({ success: true }) : fail(c, "취소 가능한 입금 대기 주문을 찾을 수 없습니다.", 409);
  });
  app.patch("/api/work/admin/live/orders/:id/items/:itemId/shipping", async c=>{
    if(!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    const orderId=id(c.req.param("id")),itemId=id(c.req.param("itemId")),b=await json(c);
    const status=String(b?.status||''),carrier=String(b?.carrier||'').trim().slice(0,60),tracking=String(b?.tracking_number||'').trim().slice(0,80);
    if(!['new','preparing','shipped','delivered'].includes(status)||(['shipped','delivered'].includes(status)&&(!carrier||!/^[A-Za-z0-9-]{5,80}$/.test(tracking))))return fail(c,"배송 상태·택배사·송장번호를 확인해 주세요.");
    const order=db.prepare("SELECT payment_status FROM live_orders WHERE id=?").get(orderId) as any;
    if(order?.payment_status!=='paid')return fail(c,"입금 확인된 주문만 출고할 수 있습니다.",409);
    const updated=db.transaction(()=>{
      const result=db.prepare('UPDATE live_order_items SET carrier=?,tracking_number=?,fulfillment_status=? WHERE id=? AND order_id=?').run(carrier,tracking,status,itemId,orderId);
      if(result.changes){
        const states=db.prepare('SELECT fulfillment_status FROM live_order_items WHERE order_id=?').all(orderId) as any[];
        const aggregate=states.every(x=>x.fulfillment_status==='delivered')?'delivered':states.every(x=>['shipped','delivered'].includes(x.fulfillment_status))?'shipped':'preparing';
        db.prepare('UPDATE live_orders SET fulfillment_status=?,updated_at=? WHERE id=?').run(aggregate,Date.now(),orderId);
        db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_order_item_shipping',?,?)").run(c.get('user')!.id,JSON.stringify({orderId,itemId,status,carrier,tracking}),Date.now());
      }return result.changes;
    })();return updated?c.json({success:true}):fail(c,"주문 상품을 찾을 수 없습니다.",404);
  });
  app.patch("/api/work/admin/live/orders/:id/shipping", async (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const orderId = id(c.req.param("id")), b = await json(c);
    const status = String(b?.status ?? ""), carrier = String(b?.carrier ?? "").trim().slice(0, 80);
    const tracking = String(b?.tracking_number ?? "").trim().slice(0, 100);
    if (!orderId || !["new", "preparing", "shipped", "delivered"].includes(status) ||
        (["shipped", "delivered"].includes(status) && (!carrier || !tracking)))
      return fail(c, "배송 상태와 택배사·송장번호를 확인해 주세요.");
    const now = Date.now();
    const changed = db.transaction(() => {
      const result = db.prepare(`UPDATE live_orders SET fulfillment_status=?,carrier=?,tracking_number=?,updated_at=?
        WHERE id=? AND payment_status='paid'`).run(status, carrier, tracking, now, orderId);
      if (result.changes) db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_order_shipping',?,?)")
        .run(c.get("user")!.id, JSON.stringify({ order_id: orderId, status }), now);
      return result.changes;
    })();
    return changed ? c.json({ success: true }) : fail(c, "결제 완료 주문을 찾을 수 없습니다.", 409);
  });
  app.post("/api/work/admin/live/orders/:id/settle", async (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    const orderId = id(c.req.param("id")), b = await json(c);
    const reference = String(b?.reference ?? "").trim().slice(0, 120);
    if (!orderId || reference.length < 3) return fail(c, "실제 정산 이체 내역의 참조번호를 입력해 주세요.");
    const now = Date.now();
    const changed = db.transaction(() => {
      const result = db.prepare(`UPDATE live_orders SET settled_at=?,settlement_reference=?,updated_at=?
        WHERE id=? AND payment_status='paid' AND fulfillment_status IN ('shipped','delivered') AND settled_at=0`)
        .run(now, reference, now, orderId);
      if (result.changes) db.prepare("INSERT INTO admin_audit(actor_id,action,note,created_at) VALUES(?,'live_order_settlement',?,?)")
        .run(c.get("user")!.id, JSON.stringify({ order_id: orderId, reference }), now);
      return result.changes;
    })();
    return changed ? c.json({ success: true }) : fail(c, "정산 가능한 배송 완료 전 주문이거나 이미 정산 기록된 주문입니다.", 409);
  });
  const shippingColumns = ["주문번호","주문일시","호스트","공급사","상품","옵션","수량","상품 금액","수령인","연락처","우편번호","주소","상세주소","배송상태","택배사","송장번호"];
  const brandShippingList = (supplierId:number) => {
    const supplier = db.prepare("SELECT id,name FROM live_suppliers WHERE id=?").get(supplierId);
    if(!supplier) return null;
    const rows = db.prepare(`SELECT o.order_code,o.created_at,h.name AS host_name,su.name AS supplier_name,
      i.product_name,i.option_name,i.quantity,i.unit_price*i.quantity AS item_amount,
      o.recipient_name,o.recipient_phone,o.postal_code,o.address,o.address_detail,i.fulfillment_status,
      COALESCE(NULLIF(i.carrier,''),o.carrier) AS carrier,COALESCE(NULLIF(i.tracking_number,''),o.tracking_number) AS tracking_number
      FROM live_order_items i JOIN live_orders o ON o.id=i.order_id
      JOIN live_storefronts s ON s.id=o.storefront_id JOIN live_host_applicants h ON h.id=s.applicant_id
      JOIN live_suppliers su ON su.id=i.supplier_id
      WHERE i.supplier_id=? AND o.payment_status='paid' ORDER BY o.id DESC,i.id`).all(supplierId) as any[];
    return {supplier,rows,summary:{orders:new Set(rows.map(row=>row.order_code)).size,items:rows.length,quantity:rows.reduce((sum,row)=>sum+row.quantity,0)}};
  };
  app.get("/api/work/admin/live/shipping-list",c=>{
    if(!admin(c)) return fail(c,"접근 권한이 없습니다.",403);
    const list=brandShippingList(id(c.req.query("supplier_id")));
    if(!list) return fail(c,"브랜드를 찾을 수 없습니다.",404);
    c.header("Cache-Control","private, no-store");return c.json(list);
  });
  app.get("/api/work/admin/live/orders.xlsx", async (c) => {
    if (!admin(c)) return fail(c, "접근 권한이 없습니다.", 403);
    if(c.req.query("supplier_id") !== undefined){
      const list=brandShippingList(id(c.req.query("supplier_id")));
      if(!list) return fail(c,"브랜드를 찾을 수 없습니다.",404);
      const workbook=new ExcelJS.Workbook(),sheet=workbook.addWorksheet("Brand Shipping");
      sheet.columns=shippingColumns.map(header=>({header,width:20}));
      for(const row of list.rows)sheet.addRow([row.order_code,new Date(row.created_at).toISOString(),row.host_name,row.supplier_name,row.product_name,row.option_name,row.quantity,row.item_amount,row.recipient_name,row.recipient_phone,row.postal_code,row.address,row.address_detail,row.fulfillment_status,row.carrier,row.tracking_number]);
      const buffer=await workbook.xlsx.writeBuffer();
      return new Response(buffer as any,{headers:{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","Content-Disposition":"attachment; filename=seoul-scent-brand-shipping.xlsx","Cache-Control":"private, no-store"}});
    }
    const rows = db.prepare(`SELECT o.*,h.name AS host_name,s.ref_code,p.brand,su.name AS supplier_name,pay.bank_reference
      FROM live_orders o JOIN live_storefronts s ON s.id=o.storefront_id
      JOIN live_host_applicants h ON h.id=s.applicant_id JOIN live_products p ON p.id=o.product_id
      LEFT JOIN live_suppliers su ON su.id=p.supplier_id LEFT JOIN live_payments pay ON pay.order_id=o.id AND pay.provider='manual_bank'
      WHERE (?='' OR o.payment_status=?) ORDER BY o.id DESC`).all(c.req.query("payment_status") || "",c.req.query("payment_status") || "") as any[];
    const workbook = new ExcelJS.Workbook(), sheet = workbook.addWorksheet("Live Orders");
    sheet.columns = ["주문번호","주문일시","호스트","판매코드","공급사","브랜드","상품","옵션","수량","품목 금액","배송비","주문 총액","결제상태","배송상태","수령인","입금자명","은행 거래 참조","연락처","이메일","우편번호","주소","상세주소","택배사","송장번호","호스트 수수료","정산일시"].map((header) => ({ header, width: 18 }));
    const linesForOrder = db.prepare(`SELECT i.*,p.brand,su.name AS supplier_name FROM live_order_items i
      JOIN live_products p ON p.id=i.product_id LEFT JOIN live_suppliers su ON su.id=i.supplier_id WHERE i.order_id=? ORDER BY i.id`);
    for (const row of rows) {
      const items = linesForOrder.all(row.id) as any[];
      for (const [index,item] of items.entries()) sheet.addRow([row.order_code,new Date(row.created_at).toISOString(),row.host_name,row.ref_code,item.supplier_name,item.brand,item.product_name,item.option_name,item.quantity,item.unit_price*item.quantity,index===0?row.shipping_fee:"",index===0?row.total_amount:"",row.payment_status,row.fulfillment_status,row.recipient_name,row.depositor_name,row.bank_reference,row.recipient_phone,row.recipient_email,row.postal_code,row.address,row.address_detail,item.carrier || row.carrier,item.tracking_number || row.tracking_number,index===0?Math.floor((row.total_amount-row.shipping_fee)*row.commission_bps/10000):"",row.settled_at ? new Date(row.settled_at).toISOString() : ""]);
    }
    const buffer = await workbook.xlsx.writeBuffer();
    return new Response(buffer as any, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": "attachment; filename=seoul-scent-live-orders.xlsx" } });
  });
}
